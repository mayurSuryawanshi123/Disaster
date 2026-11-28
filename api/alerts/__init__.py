"""
DisasterOps Alerts Outbox Consumer, Notification Dispatcher, Manual Alerts & Flood Simulation.
"""

import os
import logging
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional, Sequence, Tuple

import jwt
from fastapi import APIRouter, Header, HTTPException, status
from pydantic import BaseModel, Field

try:
    from api.sms import (
        SmsError,
        get_alert_provider,
        get_sms_allowlist,
        is_number_allowlisted,
        normalize_in,
        send_alert_sms,
    )
    from api.alerts.messages import (
        IST,
        format_alert_sms_for_user,
        format_english_sms,
        format_in_app_title,
        format_marathi_sms,
        sms_units,
        to_plain_gsm,
    )
    from api.prediction.config import LEVEL_ORDER
except ImportError:
    from sms import (
        SmsError,
        get_alert_provider,
        get_sms_allowlist,
        is_number_allowlisted,
        normalize_in,
        send_alert_sms,
    )
    from alerts.messages import (
        IST,
        format_alert_sms_for_user,
        format_english_sms,
        format_in_app_title,
        format_marathi_sms,
        sms_units,
        to_plain_gsm,
    )
    from prediction.config import LEVEL_ORDER

logger = logging.getLogger("disasterops_api.alerts")
COOLDOWN_HOURS = 12
SMS_MAX_CHARS = 160
ALERT_MSG_MAX_CHARS = 300
CUSTOM_NOTE_MAX_CHARS = 200

router = APIRouter(prefix="/internal", tags=["alerts"])

_supabase_client = None


def init_alerts_router(supabase_client) -> None:
    global _supabase_client
    _supabase_client = supabase_client


def _get_supabase():
    if _supabase_client is None:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Supabase service client is not configured.",
        )
    return _supabase_client


def _verify_internal_token(x_internal_token: Optional[str]) -> str:
    secret = os.getenv("MFA_SECRET") or os.getenv("JWT_SECRET") or ""
    if not secret:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="MFA_SECRET is not configured on the server.",
        )
    if not x_internal_token:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Missing X-Internal-Token header.",
        )
    try:
        payload = jwt.decode(x_internal_token, secret, algorithms=["HS256"])
        if payload.get("type") != "internal_service":
            raise HTTPException(status_code=403, detail="Invalid internal token type.")
        return str(payload.get("sub") or "system")
    except HTTPException:
        raise
    except Exception:
        raise HTTPException(status_code=401, detail="Invalid or expired internal token.")


def _require_role(supabase, user_id: str, allowed_roles: Tuple[str, ...]) -> str:
    res = (
        supabase.table("profiles")
        .select("role")
        .eq("id", user_id)
        .maybe_single()
        .execute()
    )
    role = (res.data or {}).get("role") if res and res.data else None
    if role not in allowed_roles:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"Forbidden: requires role in {', '.join(allowed_roles)}.",
        )
    return str(role)


def format_alert_message(
    level: str,
    hazards: List[str],
    taluka_name: str,
    valid_until_dt: datetime,
) -> str:
    """Build concise English GSM summary message (<= 160 chars)."""
    return format_english_sms(level, hazards, taluka_name, valid_until_dt)


def _normalize_lang(lang: Optional[str]) -> str:
    return "en" if str(lang or "").strip().lower() == "en" else "mr"


def _parse_iso_dt(raw: Optional[str]) -> datetime:
    if raw:
        try:
            dt = datetime.fromisoformat(str(raw).replace("Z", "+00:00"))
            return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)
        except ValueError:
            pass
    return datetime.now(timezone.utc) + timedelta(hours=6)


def _extract_alert_hazards(alert: Dict[str, Any]) -> List[str]:
    haz = alert.get("hazards")
    if isinstance(haz, list) and len(haz) > 0:
        return [str(h) for h in haz if h]
    dtype = alert.get("disaster_type")
    return [str(dtype)] if dtype else ["other"]


def _is_suppressed_by_cooldown(
    taluka_id: str,
    disaster_type: str,
    level: str,
    recent_alerts: List[Dict[str, Any]],
) -> bool:
    """
    Return True if an active ('sent') alert already exists for the same
    (taluka, disaster_type) within 12 hours at an equal or higher level.
    """
    new_rank = LEVEL_ORDER.get(level, 0)
    label_needle = disaster_type.replace("_", " ").lower()

    for alert in recent_alerts:
        if alert.get("status") != "sent":
            continue
        if taluka_id not in (alert.get("taluka_ids") or []):
            continue
        alert_dtype = str(alert.get("disaster_type") or "")
        alert_hazards = [str(h) for h in (alert.get("hazards") or [])]
        alert_title = str(alert.get("title") or "").lower()
        covers_hazard = (
            alert_dtype == disaster_type
            or disaster_type in alert_hazards
            or label_needle in alert_title
        )
        if not covers_hazard:
            continue

        existing_rank = LEVEL_ORDER.get(str(alert.get("level") or ""), 0)
        if existing_rank >= new_rank:
            return True

    return False


async def dispatch_alert_notifications(
    supabase,
    alert: Dict[str, Any],
    *,
    taluka_map: Optional[Dict[str, Dict[str, Any]]] = None,
    include_all_users: bool = False,
) -> Dict[str, int]:
    """
    Create in_app notifications for all eligible recipients (recording each user's
    preferred_language), and send SMS ONLY when alert.level == 'critical' to users
    with sms_alerts_enabled = true, formatted in each user's preferred_language
    (Marathi <= 70 UTF-16 units by default, English <= 160 GSM chars).
    One SMS per user per alert. Never blocks other recipients if one SMS fails.
    """
    taluka_ids = list(alert.get("taluka_ids") or [])
    taluka_set = set(taluka_ids)

    if taluka_map is None:
        t_res = supabase.table("talukas").select("id, name, name_mr").execute()
        taluka_map = {t["id"]: t for t in (t_res.data or [])}

    prof_res = (
        supabase.table("profiles")
        .select(
            "id, role, taluka_id, phone, preferred_language, alerts_enabled, sms_alerts_enabled"
        )
        .execute()
    )
    profiles = prof_res.data or []

    recipients: List[Dict[str, Any]] = []
    seen_ids = set()
    for p in profiles:
        uid = p.get("id")
        if not uid or uid in seen_ids:
            continue
        if p.get("is_active") is False:
            continue
        role = p.get("role") or "citizen"
        is_staff = role in ("authority", "admin")
        in_taluka = p.get("taluka_id") in taluka_set and bool(p.get("alerts_enabled", True))
        if include_all_users or is_staff or in_taluka:
            seen_ids.add(uid)
            recipients.append(p)

    in_app_rows = [
        {
            "alert_id": alert["id"],
            "user_id": r["id"],
            "channel": "in_app",
            "language": _normalize_lang(r.get("preferred_language")),
            "status": "sent",
            "skip_reason": None,
        }
        for r in recipients
    ]
    for i in range(0, len(in_app_rows), 500):
        chunk = in_app_rows[i : i + 500]
        supabase.table("notifications").upsert(
            chunk, on_conflict="alert_id,user_id,channel"
        ).execute()

    stats = {
        "in_app_sent": len(in_app_rows),
        "sms_sent": 0,
        "sms_skipped": 0,
        "sms_failed": 0,
    }

    if alert.get("level") != "critical":
        return stats

    hazards = _extract_alert_hazards(alert)
    valid_until_dt = _parse_iso_dt(alert.get("valid_until"))
    default_taluka_id = taluka_ids[0] if taluka_ids else None
    default_taluka = taluka_map.get(default_taluka_id or "", {}) if taluka_map else {}
    provider = get_alert_provider()

    for r in recipients:
        if not bool(r.get("sms_alerts_enabled", True)):
            continue

        uid = r["id"]
        user_lang = _normalize_lang(r.get("preferred_language"))
        raw_phone = (r.get("phone") or "").strip()
        try:
            norm_phone = normalize_in(raw_phone)
        except SmsError:
            supabase.table("notifications").upsert(
                {
                    "alert_id": alert["id"],
                    "user_id": uid,
                    "channel": "sms",
                    "language": user_lang,
                    "status": "failed",
                    "skip_reason": "invalid phone number",
                },
                on_conflict="alert_id,user_id,channel",
            ).execute()
            stats["sms_failed"] += 1
            continue

        if provider == "demo":
            supabase.table("notifications").upsert(
                {
                    "alert_id": alert["id"],
                    "user_id": uid,
                    "channel": "sms",
                    "language": user_lang,
                    "status": "skipped",
                    "skip_reason": "demo",
                },
                on_conflict="alert_id,user_id,channel",
            ).execute()
            stats["sms_skipped"] += 1
            continue

        if not is_number_allowlisted(norm_phone):
            supabase.table("notifications").upsert(
                {
                    "alert_id": alert["id"],
                    "user_id": uid,
                    "channel": "sms",
                    "language": user_lang,
                    "status": "skipped",
                    "skip_reason": "not allowlisted",
                },
                on_conflict="alert_id,user_id,channel",
            ).execute()
            stats["sms_skipped"] += 1
            continue

        user_tid = r.get("taluka_id")
        target_taluka = (
            taluka_map.get(user_tid)
            if (user_tid and user_tid in taluka_set and taluka_map)
            else default_taluka
        ) or {}
        t_en = str(target_taluka.get("name") or "Pune Division")
        t_mr = str(target_taluka.get("name_mr") or t_en)

        sms_text = format_alert_sms_for_user(
            user_lang,
            str(alert.get("level") or "critical"),
            hazards,
            t_en,
            t_mr,
            valid_until_dt,
        )

        try:
            result = await send_alert_sms([norm_phone], sms_text)
            if result == "demo":
                notif_status = "skipped"
                skip_reason = "demo"
                stats["sms_skipped"] += 1
            elif result == "skipped":
                notif_status = "skipped"
                skip_reason = "not allowlisted"
                stats["sms_skipped"] += 1
            else:
                notif_status = "sent"
                skip_reason = None
                stats["sms_sent"] += 1
        except SmsError as exc:
            notif_status = "failed"
            skip_reason = str(exc)[:200]
            stats["sms_failed"] += 1

        supabase.table("notifications").upsert(
            {
                "alert_id": alert["id"],
                "user_id": uid,
                "channel": "sms",
                "language": user_lang,
                "status": notif_status,
                "skip_reason": skip_reason,
            },
            on_conflict="alert_id,user_id,channel",
        ).execute()

    return stats


async def process_alert_events(
    supabase,
    *,
    ignore_cooldown: bool = False,
    is_simulated: bool = False,
) -> Dict[str, Any]:
    """
    Consume pending rows from alert_events, group per taluka per run into ONE
    alert listing all non-suppressed hazards, enforce 12h cooldown unless level
    escalates, create alerts + notifications, and mark outbox rows processed.
    """
    pending_res = (
        supabase.table("alert_events")
        .select("*")
        .eq("status", "pending")
        .order("created_at", desc=False)
        .execute()
    )
    pending_events: List[Dict[str, Any]] = pending_res.data or []
    if not pending_events:
        return {
            "processed": 0,
            "alerts_created": 0,
            "suppressed": 0,
            "in_app_sent": 0,
            "sms_sent": 0,
            "sms_skipped": 0,
            "sms_failed": 0,
            "alerts": [],
        }

    now_utc = datetime.now(timezone.utc)
    now_iso = now_utc.isoformat()
    cooldown_cutoff = (now_utc - timedelta(hours=COOLDOWN_HOURS)).isoformat()

    taluka_res = supabase.table("talukas").select("id, name, name_mr").execute()
    taluka_map = {t["id"]: t for t in (taluka_res.data or [])}

    recent_res = (
        supabase.table("alerts")
        .select("id, disaster_type, hazards, level, title, taluka_ids, status, created_at")
        .eq("status", "sent")
        .gte("created_at", cooldown_cutoff)
        .execute()
    )
    recent_alerts: List[Dict[str, Any]] = list(recent_res.data or [])

    pred_ids = list({e["prediction_id"] for e in pending_events if e.get("prediction_id")})
    pred_map: Dict[str, Dict[str, Any]] = {}
    if pred_ids:
        for i in range(0, len(pred_ids), 200):
            chunk_ids = pred_ids[i : i + 200]
            p_res = (
                supabase.table("predictions")
                .select("id, valid_until, inputs")
                .in_("id", chunk_ids)
                .execute()
            )
            for p in p_res.data or []:
                pred_map[p["id"]] = p

    grouped: Dict[str, List[Dict[str, Any]]] = {}
    for ev in pending_events:
        grouped.setdefault(ev["taluka_id"], []).append(ev)

    summary = {
        "processed": len(pending_events),
        "alerts_created": 0,
        "suppressed": 0,
        "in_app_sent": 0,
        "sms_sent": 0,
        "sms_skipped": 0,
        "sms_failed": 0,
        "alerts": [],
    }

    for taluka_id, events in grouped.items():
        active_events: List[Dict[str, Any]] = []
        suppressed_ids: List[str] = []

        for ev in events:
            pred = pred_map.get(ev.get("prediction_id") or "", {})
            ev_is_sim = is_simulated or bool((pred.get("inputs") or {}).get("simulated"))
            if (
                not ignore_cooldown
                and not ev_is_sim
                and _is_suppressed_by_cooldown(
                    taluka_id, ev["disaster_type"], ev["level"], recent_alerts
                )
            ):
                suppressed_ids.append(ev["id"])
            else:
                active_events.append(ev)

        if suppressed_ids:
            supabase.table("alert_events").update(
                {"status": "skipped", "processed_at": now_iso}
            ).in_("id", suppressed_ids).execute()
            summary["suppressed"] += len(suppressed_ids)

        if not active_events:
            continue

        sorted_events = sorted(
            active_events,
            key=lambda e: LEVEL_ORDER.get(str(e.get("level") or ""), 0),
            reverse=True,
        )
        max_level = str(sorted_events[0]["level"])
        primary_type = str(sorted_events[0]["disaster_type"])
        hazards = list(dict.fromkeys(str(e["disaster_type"]) for e in sorted_events))

        t_row = taluka_map.get(taluka_id) or {}
        taluka_name = str(t_row.get("name") or taluka_id)
        taluka_mr = str(t_row.get("name_mr") or taluka_name)
        title = to_plain_gsm(format_in_app_title("en", max_level, hazards, taluka_name))[:160]

        valid_until_dt = now_utc + timedelta(hours=6)
        first_pred = pred_map.get(sorted_events[0].get("prediction_id") or "", {})
        if first_pred.get("valid_until"):
            valid_until_dt = _parse_iso_dt(str(first_pred["valid_until"]))

        message = format_english_sms(max_level, hazards, taluka_name, valid_until_dt)
        sim_flag = is_simulated or any(
            bool((pred_map.get(e.get("prediction_id") or "", {}).get("inputs") or {}).get("simulated"))
            for e in sorted_events
        )

        ins = (
            supabase.table("alerts")
            .insert(
                {
                    "disaster_type": primary_type,
                    "hazards": hazards,
                    "level": max_level,
                    "title": title,
                    "message": message[:ALERT_MSG_MAX_CHARS],
                    "taluka_ids": [taluka_id],
                    "valid_until": valid_until_dt.isoformat(),
                    "status": "sent",
                    "source": "auto",
                    "custom_note": None,
                    "is_simulated": sim_flag,
                    "created_by": None,
                }
            )
            .execute()
        )
        created_alert = (ins.data or [None])[0]
        if created_alert:
            recent_alerts.append(created_alert)
            dispatch_stats = await dispatch_alert_notifications(
                supabase, created_alert, taluka_map=taluka_map
            )
            mr_preview = format_marathi_sms(max_level, hazards, taluka_mr)
            summary["alerts_created"] += 1
            summary["in_app_sent"] += dispatch_stats["in_app_sent"]
            summary["sms_sent"] += dispatch_stats["sms_sent"]
            summary["sms_skipped"] += dispatch_stats["sms_skipped"]
            summary["sms_failed"] += dispatch_stats["sms_failed"]
            summary["alerts"].append(
                {
                    **created_alert,
                    "stats": dispatch_stats,
                    "sms_preview_mr": mr_preview,
                    "sms_preview_mr_units": sms_units(mr_preview),
                    "sms_preview_en": message,
                }
            )

        active_ids = [e["id"] for e in active_events]
        supabase.table("alert_events").update(
            {"status": "sent", "processed_at": now_iso}
        ).in_("id", active_ids).execute()

    return summary


# ---------------------------------------------------------------------------
# Internal API Schemas & Endpoints (called by Next.js server routes)
# ---------------------------------------------------------------------------
class AlertPreviewRequest(BaseModel):
    disaster_type: str
    level: str
    taluka_ids: List[str] = Field(..., min_length=1)
    valid_until: Optional[str] = None
    send_to_all: bool = False


class AlertCreateRequest(BaseModel):
    disaster_type: str
    level: str
    taluka_ids: List[str] = Field(..., min_length=1)
    valid_until: str
    custom_note: Optional[str] = Field(None, max_length=200)
    message: Optional[str] = Field(None, max_length=300)
    title: Optional[str] = Field(None, max_length=160)
    send_to_all: bool = False


class ProfileSettingsUpdateRequest(BaseModel):
    taluka_id: str
    preferred_language: str = "mr"
    alerts_enabled: bool = True
    sms_alerts_enabled: bool = True


class SimulateRequest(BaseModel):
    taluka_id: str


@router.post("/alerts/preview")
async def internal_preview_alert(
    payload: AlertPreviewRequest,
    x_internal_token: Optional[str] = Header(None, alias="X-Internal-Token"),
):
    actor_id = _verify_internal_token(x_internal_token)
    supabase = _get_supabase()
    _require_role(supabase, actor_id, ("authority", "admin"))

    taluka_res = (
        supabase.table("talukas")
        .select("id, name, name_mr")
        .in_("id", payload.taluka_ids)
        .execute()
    )
    taluka_rows = taluka_res.data or []
    taluka_name_map = {t["id"]: t["name"] for t in taluka_rows}
    taluka_mr_map = {t["id"]: (t.get("name_mr") or t["name"]) for t in taluka_rows}
    selected_set = set(payload.taluka_ids)

    prof_res = (
        supabase.table("profiles")
        .select("id, role, taluka_id, preferred_language, alerts_enabled, sms_alerts_enabled")
        .execute()
    )
    profiles = prof_res.data or []

    per_taluka: Dict[str, Dict[str, Any]] = {
        tid: {
            "taluka_id": tid,
            "taluka_name": taluka_name_map.get(tid, tid),
            "taluka_name_mr": taluka_mr_map.get(tid, taluka_name_map.get(tid, tid)),
            "in_app_count": 0,
            "sms_count": 0,
        }
        for tid in payload.taluka_ids
    }

    recipient_ids = set()
    sms_recipient_ids = set()
    staff_in_app = 0
    staff_sms = 0
    is_critical = payload.level == "critical"

    for p in profiles:
        uid = p.get("id")
        if not uid or p.get("is_active") is False:
            continue
        role = p.get("role") or "citizen"
        tid = p.get("taluka_id")
        alerts_on = bool(p.get("alerts_enabled", True))
        sms_on = bool(p.get("sms_alerts_enabled", True))

        if role in ("authority", "admin") or (payload.send_to_all and tid not in selected_set):
            if uid not in recipient_ids:
                recipient_ids.add(uid)
                staff_in_app += 1
            if is_critical and sms_on and uid not in sms_recipient_ids:
                sms_recipient_ids.add(uid)
                staff_sms += 1
        elif tid in selected_set and (alerts_on or payload.send_to_all):
            if uid not in recipient_ids:
                recipient_ids.add(uid)
                per_taluka[tid]["in_app_count"] += 1
            if is_critical and sms_on and uid not in sms_recipient_ids:
                sms_recipient_ids.add(uid)
                per_taluka[tid]["sms_count"] += 1

    first_tid = payload.taluka_ids[0]
    sample_en = taluka_name_map.get(first_tid, "Pune Division")
    sample_mr = taluka_mr_map.get(first_tid, sample_en)
    valid_dt = _parse_iso_dt(payload.valid_until)
    mr_sms = format_marathi_sms(payload.level, [payload.disaster_type], sample_mr)
    en_sms = format_english_sms(payload.level, [payload.disaster_type], sample_en, valid_dt)

    return {
        "per_taluka": list(per_taluka.values()),
        "authority_admin_in_app": staff_in_app,
        "authority_admin_sms": staff_sms if is_critical else 0,
        "total_in_app": len(recipient_ids),
        "total_sms": len(sms_recipient_ids) if is_critical else 0,
        "sms_provider": get_alert_provider(),
        "allowlist_active": len(get_sms_allowlist()) > 0,
        "sms_preview_mr": mr_sms,
        "sms_preview_mr_units": sms_units(mr_sms),
        "sms_preview_en": en_sms,
        "sms_preview_en_chars": len(en_sms),
    }


@router.post("/alerts/create")
async def internal_create_alert(
    payload: AlertCreateRequest,
    x_internal_token: Optional[str] = Header(None, alias="X-Internal-Token"),
):
    actor_id = _verify_internal_token(x_internal_token)
    supabase = _get_supabase()
    _require_role(supabase, actor_id, ("authority", "admin"))

    if payload.level not in ("low", "moderate", "high", "critical"):
        raise HTTPException(status_code=400, detail="Invalid alert level.")

    taluka_res = (
        supabase.table("talukas")
        .select("id, name, name_mr")
        .in_("id", payload.taluka_ids)
        .execute()
    )
    taluka_rows = taluka_res.data or []
    if len(taluka_rows) == 0:
        raise HTTPException(status_code=400, detail="At least one valid taluka is required.")

    taluka_map = {t["id"]: t for t in taluka_rows}
    taluka_names = [t["name"] for t in taluka_rows]
    area_label = (
        taluka_names[0]
        if len(taluka_names) == 1
        else f"{len(taluka_names)} talukas ({taluka_names[0]} + {len(taluka_names) - 1} more)"
    )
    valid_dt = _parse_iso_dt(payload.valid_until)
    title = to_plain_gsm(
        payload.title
        or format_in_app_title("en", payload.level, [payload.disaster_type], area_label)
    )[:160]
    generated_msg = format_english_sms(
        payload.level, [payload.disaster_type], taluka_names[0], valid_dt
    )
    clean_message = (
        to_plain_gsm(payload.message)[:ALERT_MSG_MAX_CHARS]
        if payload.message and payload.message.strip()
        else generated_msg
    )
    clean_note = (payload.custom_note or "").strip()[:CUSTOM_NOTE_MAX_CHARS] or None

    ins = (
        supabase.table("alerts")
        .insert(
            {
                "disaster_type": payload.disaster_type,
                "hazards": [payload.disaster_type],
                "level": payload.level,
                "title": title,
                "message": clean_message,
                "taluka_ids": [t["id"] for t in taluka_rows],
                "valid_until": payload.valid_until,
                "status": "sent",
                "source": "manual",
                "custom_note": clean_note,
                "is_simulated": False,
                "created_by": actor_id,
            }
        )
        .execute()
    )
    alert = (ins.data or [None])[0]
    if not alert:
        raise HTTPException(status_code=500, detail="Failed to create alert.")

    stats = await dispatch_alert_notifications(
        supabase,
        alert,
        taluka_map=taluka_map,
        include_all_users=payload.send_to_all,
    )

    supabase.table("audit_logs").insert(
        {
            "user_id": actor_id,
            "action": "alert.created",
            "entity": "alert",
            "entity_id": str(alert["id"]),
            "details": {
                "source": "manual",
                "disaster_type": payload.disaster_type,
                "level": payload.level,
                "taluka_ids": alert["taluka_ids"],
                "send_to_all": payload.send_to_all,
                "has_custom_note": Boolean_note(clean_note),
                "stats": stats,
            },
        }
    ).execute()

    return {"alert": alert, "stats": stats}


def Boolean_note(val: Optional[str]) -> bool:
    return bool(val)


@router.post("/alerts/{alert_id}/cancel")
async def internal_cancel_alert(
    alert_id: str,
    x_internal_token: Optional[str] = Header(None, alias="X-Internal-Token"),
):
    actor_id = _verify_internal_token(x_internal_token)
    supabase = _get_supabase()
    _require_role(supabase, actor_id, ("authority", "admin"))

    existing = (
        supabase.table("alerts")
        .select("*")
        .eq("id", alert_id)
        .maybe_single()
        .execute()
    )
    if not existing or not existing.data:
        raise HTTPException(status_code=404, detail="Alert not found.")
    if existing.data.get("status") == "cancelled":
        return {"alert": existing.data}

    upd = (
        supabase.table("alerts")
        .update({"status": "cancelled"})
        .eq("id", alert_id)
        .execute()
    )
    updated = (upd.data or [existing.data])[0]

    supabase.table("audit_logs").insert(
        {
            "user_id": actor_id,
            "action": "alert.cancelled",
            "entity": "alert",
            "entity_id": str(alert_id),
            "details": {
                "previous_status": existing.data.get("status"),
                "new_status": "cancelled",
                "note": "Sent SMS messages cannot be recalled.",
            },
        }
    ).execute()

    return {"alert": updated}


@router.get("/profiles/settings")
async def internal_get_profile_settings(
    x_internal_token: Optional[str] = Header(None, alias="X-Internal-Token"),
):
    user_id = _verify_internal_token(x_internal_token)
    supabase = _get_supabase()
    res = (
        supabase.table("profiles")
        .select(
            "id, full_name, phone, role, taluka_id, preferred_language, alerts_enabled, sms_alerts_enabled"
        )
        .eq("id", user_id)
        .maybe_single()
        .execute()
    )
    if not res or not res.data:
        raise HTTPException(status_code=404, detail="Profile not found.")
    return {"profile": res.data}


@router.patch("/profiles/settings")
async def internal_update_profile_settings(
    payload: ProfileSettingsUpdateRequest,
    x_internal_token: Optional[str] = Header(None, alias="X-Internal-Token"),
):
    user_id = _verify_internal_token(x_internal_token)
    supabase = _get_supabase()

    lang = payload.preferred_language.strip().lower()
    if lang not in ("mr", "en"):
        raise HTTPException(status_code=400, detail="Language must be 'mr' or 'en'.")

    t_res = (
        supabase.table("talukas")
        .select("id, name, name_mr")
        .eq("id", payload.taluka_id)
        .maybe_single()
        .execute()
    )
    if not t_res or not t_res.data:
        raise HTTPException(status_code=400, detail="Selected taluka does not exist.")

    upd = (
        supabase.table("profiles")
        .update(
            {
                "taluka_id": payload.taluka_id,
                "preferred_language": lang,
                "alerts_enabled": payload.alerts_enabled,
                "sms_alerts_enabled": payload.sms_alerts_enabled,
            }
        )
        .eq("id", user_id)
        .execute()
    )
    updated = (upd.data or [None])[0]
    return {"profile": updated}


async def clear_simulation_data(supabase) -> Dict[str, int]:
    """Remove all simulated alerts, notifications, predictions, alert_events, and weather_snapshots."""
    sim_alerts = supabase.table("alerts").delete().eq("is_simulated", True).execute()
    sim_preds = (
        supabase.table("predictions")
        .delete()
        .contains("inputs", {"simulated": True})
        .execute()
    )
    sim_weather = (
        supabase.table("weather_snapshots")
        .delete()
        .contains("raw", {"simulated": True})
        .execute()
    )
    return {
        "alerts_removed": len(sim_alerts.data or []),
        "predictions_removed": len(sim_preds.data or []),
        "weather_rows_removed": len(sim_weather.data or []),
    }


async def simulate_critical_flood(supabase, taluka_id: str, actor_id: Optional[str] = None) -> Dict[str, Any]:
    """
    Insert clearly tagged simulated weather_snapshots (raw: {"simulated": true})
    for the target taluka to trigger a CRITICAL flood prediction, run predictions +
    process_alert_events, and return the resulting alert with Marathi SMS preview.
    """
    try:
        from api.prediction.engine import run_predictions
    except ImportError:
        from prediction.engine import run_predictions

    taluka_res = (
        supabase.table("talukas")
        .select("id, name, name_mr")
        .eq("id", taluka_id)
        .maybe_single()
        .execute()
    )
    if not taluka_res or not taluka_res.data:
        raise HTTPException(status_code=404, detail="Taluka not found.")
    taluka = taluka_res.data

    await clear_simulation_data(supabase)

    now_ist = datetime.now(IST)
    cur_hour = now_ist.replace(minute=0, second=0, microsecond=0)
    fetched_iso = datetime.now(timezone.utc).isoformat()

    sim_rows: List[Dict[str, Any]] = [
        {
            "taluka_id": taluka_id,
            "fetched_at": fetched_iso,
            "forecast_for": (cur_hour - timedelta(minutes=30)).isoformat(),
            "is_forecast": False,
            "temp_c": 24.5,
            "humidity": 94.0,
            "wind_kmh": 18.0,
            "wind_gust_kmh": 26.0,
            "rain_mm": 1.0,
            "precipitation_probability": 95,
            "soil_moisture": 0.45,
            "pressure_hpa": 1004.0,
            "raw": {"simulated": True, "scenario": "critical_flood"},
        }
    ]
    for h in range(25, 49):
        ts = cur_hour - timedelta(hours=h, minutes=30)
        sim_rows.append(
            {
                "taluka_id": taluka_id,
                "fetched_at": fetched_iso,
                "forecast_for": ts.isoformat(),
                "is_forecast": False,
                "temp_c": 24.0,
                "humidity": 95.0,
                "wind_kmh": 20.0,
                "wind_gust_kmh": 28.0,
                "rain_mm": 12.5,
                "precipitation_probability": 100,
                "soil_moisture": 0.45,
                "pressure_hpa": 1002.0,
                "raw": {"simulated": True, "scenario": "critical_flood"},
            }
        )

    supabase.table("weather_snapshots").upsert(
        sim_rows, on_conflict="taluka_id,forecast_for"
    ).execute()

    async def _no_quakes(_now):
        return [], False

    pred_summary = await run_predictions(
        supabase,
        fetch_quakes_fn=_no_quakes,
        ignore_alert_cooldown=True,
        force_simulated_alerts=True,
    )

    alert_summary = pred_summary.get("alerts") or {}
    created_alerts = alert_summary.get("alerts") or []

    sim_alert = next(
        (a for a in created_alerts if taluka_id in (a.get("taluka_ids") or [])),
        None,
    )
    if sim_alert is None:
        p_res = (
            supabase.table("predictions")
            .select("id, valid_until")
            .eq("taluka_id", taluka_id)
            .eq("disaster_type", "flood")
            .order("created_at", desc=True)
            .limit(1)
            .execute()
        )
        latest_p = (p_res.data or [None])[0]
        if latest_p:
            supabase.table("alert_events").insert(
                {
                    "prediction_id": latest_p["id"],
                    "taluka_id": taluka_id,
                    "disaster_type": "flood",
                    "level": "critical",
                    "previous_level": "high",
                    "status": "pending",
                }
            ).execute()
            extra = await process_alert_events(
                supabase, ignore_cooldown=True, is_simulated=True
            )
            extra_alerts = extra.get("alerts") or []
            if extra_alerts:
                sim_alert = extra_alerts[0]

    if sim_alert and "sms_preview_mr" not in sim_alert:
        t_mr = str(taluka.get("name_mr") or taluka.get("name") or "पुणे")
        mr_sms = format_marathi_sms("critical", _extract_alert_hazards(sim_alert), t_mr)
        sim_alert = {
            **sim_alert,
            "sms_preview_mr": mr_sms,
            "sms_preview_mr_units": sms_units(mr_sms),
        }

    if actor_id:
        supabase.table("audit_logs").insert(
            {
                "user_id": actor_id,
                "action": "simulation.flood_critical",
                "entity": "taluka",
                "entity_id": str(taluka_id),
                "details": {
                    "taluka_name": taluka["name"],
                    "weather_rows_inserted": len(sim_rows),
                    "alert_id": sim_alert["id"] if sim_alert else None,
                },
            }
        ).execute()

    return {
        "taluka": taluka,
        "weather_rows_inserted": len(sim_rows),
        "prediction": pred_summary,
        "alert": sim_alert,
    }


@router.post("/admin/simulate")
async def internal_simulate_flood(
    payload: SimulateRequest,
    x_internal_token: Optional[str] = Header(None, alias="X-Internal-Token"),
):
    actor_id = _verify_internal_token(x_internal_token)
    supabase = _get_supabase()
    _require_role(supabase, actor_id, ("admin",))
    return await simulate_critical_flood(supabase, payload.taluka_id, actor_id=actor_id)


@router.delete("/admin/simulate")
async def internal_clear_simulation(
    x_internal_token: Optional[str] = Header(None, alias="X-Internal-Token"),
):
    actor_id = _verify_internal_token(x_internal_token)
    supabase = _get_supabase()
    _require_role(supabase, actor_id, ("admin",))
    removed = await clear_simulation_data(supabase)
    supabase.table("audit_logs").insert(
        {
            "user_id": actor_id,
            "action": "simulation.cleared",
            "entity": "simulation",
            "entity_id": "all",
            "details": removed,
        }
    ).execute()
    return {"cleared": True, **removed}
