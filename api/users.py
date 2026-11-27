"""
DisasterOps Staff User, Role, Scope, Suspension & Phone Reveal Endpoints (Internal API).
All endpoints require a valid X-Internal-Token signed with MFA_SECRET, re-verify the
actor's role, active status, and scope server-side from Supabase, never return raw phone
numbers except on admin-only audited reveal, and write audit_logs for every mutation.
"""

import secrets
import time
from collections import defaultdict, deque
from datetime import datetime, timezone
from typing import Any, Deque, Dict, List, Optional, Set, Tuple

import jwt
from fastapi import APIRouter, Header, HTTPException, status
from pydantic import BaseModel, Field

try:
    from api.permissions import (
        ALL_ROLES,
        ROLE_RANK,
        can_manage_role,
        mask_phone_number,
        role_has_permission,
    )
    from api.sms import SmsError, to_e164_in
except ImportError:
    from permissions import (
        ALL_ROLES,
        ROLE_RANK,
        can_manage_role,
        mask_phone_number,
        role_has_permission,
    )
    from sms import SmsError, to_e164_in

router = APIRouter(prefix="/internal/users", tags=["internal-users"])

_supabase = None
_jwt_secret: str = ""
_rate_buckets: Dict[str, Deque[float]] = defaultdict(deque)
_RATE_LIMIT_WINDOW_SEC = 60.0
_RATE_LIMIT_MAX_MUTATIONS = 30


def init_users_router(supabase_client: Any, jwt_secret: str) -> None:
    global _supabase, _jwt_secret
    _supabase = supabase_client
    _jwt_secret = jwt_secret or ""


def _require_sb() -> Any:
    if not _supabase:
        raise HTTPException(status_code=500, detail="Supabase client is not configured.")
    return _supabase


def _verify_internal_actor(x_internal_token: Optional[str]) -> str:
    if not _jwt_secret:
        raise HTTPException(status_code=500, detail="MFA_SECRET is not configured.")
    if not x_internal_token:
        raise HTTPException(status_code=401, detail="Missing internal token.")
    try:
        payload = jwt.decode(x_internal_token, _jwt_secret, algorithms=["HS256"])
        if payload.get("type") != "internal_service":
            raise HTTPException(status_code=403, detail="Invalid internal token type.")
        sub = str(payload.get("sub") or "").strip()
        if not sub:
            raise HTTPException(status_code=401, detail="Missing actor subject.")
        return sub
    except HTTPException:
        raise
    except Exception:
        raise HTTPException(status_code=401, detail="Invalid or expired internal token.")


def _enforce_rate_limit(actor_id: str) -> None:
    now = time.monotonic()
    q = _rate_buckets[actor_id]
    cutoff = now - _RATE_LIMIT_WINDOW_SEC
    while q and q[0] < cutoff:
        q.popleft()
    if len(q) >= _RATE_LIMIT_MAX_MUTATIONS:
        raise HTTPException(
            status_code=429,
            detail="Rate limit exceeded for user management actions. Please wait a minute.",
        )
    q.append(now)


def _safe_select_all(sb: Any, table: str, cols: str) -> List[Dict[str, Any]]:
    try:
        res = sb.table(table).select(cols).execute()
        return list(res.data or [])
    except Exception:
        return []


def _load_actor_context(sb: Any, actor_id: str) -> Dict[str, Any]:
    prof_res = (
        sb.table("profiles")
        .select("id, full_name, role, is_active, taluka_id")
        .eq("id", actor_id)
        .maybe_single()
        .execute()
    )
    prof = prof_res.data if prof_res else None
    if not prof:
        raise HTTPException(status_code=403, detail="Actor profile not found.")
    if prof.get("is_active") is False:
        raise HTTPException(status_code=403, detail="Account suspended.")

    role = str(prof.get("role") or "citizen")
    scopes = _safe_select_all(
        sb,
        "staff_scopes",
        "id, user_id, district_id, taluka_id, shelter_id, team_id",
    )
    actor_scopes = [s for s in scopes if s.get("user_id") == actor_id]

    is_global = role == "admin" or (role == "authority" and len(actor_scopes) == 0)

    # Expand district / taluka reach of actor_scopes
    talukas = _safe_select_all(sb, "talukas", "id, name, district_id")
    taluka_district = {t["id"]: t.get("district_id") for t in talukas}
    shelters = _safe_select_all(sb, "shelters", "id, name, taluka_id")
    shelter_taluka = {s["id"]: s.get("taluka_id") for s in shelters}
    teams = _safe_select_all(sb, "rescue_teams", "id, name, taluka_id")
    team_taluka = {t["id"]: t.get("taluka_id") for t in teams}

    allowed_districts: Set[str] = set()
    allowed_talukas: Set[str] = set()
    allowed_shelters: Set[str] = set()
    allowed_teams: Set[str] = set()

    for s in actor_scopes:
        if s.get("district_id"):
            allowed_districts.add(s["district_id"])
        if s.get("taluka_id"):
            tid = s["taluka_id"]
            allowed_talukas.add(tid)
            if taluka_district.get(tid):
                allowed_districts.add(taluka_district[tid])
        if s.get("shelter_id"):
            sid = s["shelter_id"]
            allowed_shelters.add(sid)
            tid = shelter_taluka.get(sid)
            if tid:
                allowed_talukas.add(tid)
                if taluka_district.get(tid):
                    allowed_districts.add(taluka_district[tid])
        if s.get("team_id"):
            rt_id = s["team_id"]
            allowed_teams.add(rt_id)
            tid = team_taluka.get(rt_id)
            if tid:
                allowed_talukas.add(tid)
                if taluka_district.get(tid):
                    allowed_districts.add(taluka_district[tid])

    for t in talukas:
        if t.get("district_id") in allowed_districts:
            allowed_talukas.add(t["id"])

    return {
        "id": actor_id,
        "role": role,
        "is_global": is_global,
        "scopes": actor_scopes,
        "allowed_districts": allowed_districts,
        "allowed_talukas": allowed_talukas,
        "allowed_shelters": allowed_shelters,
        "allowed_teams": allowed_teams,
        "taluka_district": taluka_district,
        "shelter_taluka": shelter_taluka,
        "team_taluka": team_taluka,
    }


def _user_in_actor_scope(
    actor: Dict[str, Any],
    profile: Dict[str, Any],
    user_scopes: List[Dict[str, Any]],
) -> bool:
    if actor["is_global"]:
        return True
    # Match user's home taluka OR any of user's staff_scopes inside actor's districts
    home_taluka = profile.get("taluka_id")
    if home_taluka and home_taluka in actor["allowed_talukas"]:
        return True
    for s in user_scopes:
        if s.get("district_id") and s["district_id"] in actor["allowed_districts"]:
            return True
        if s.get("taluka_id") and s["taluka_id"] in actor["allowed_talukas"]:
            return True
    return False


def _sanitize_audit_details(details: Any) -> Any:
    """Recursively redact any phone fields before returning audit details to non-privileged UI."""
    if isinstance(details, dict):
        out = {}
        for k, v in details.items():
            if "phone" in k.lower():
                out[k] = mask_phone_number(str(v) if v is not None else "")
            else:
                out[k] = _sanitize_audit_details(v)
        return out
    if isinstance(details, list):
        return [_sanitize_audit_details(item) for item in details]
    return details


def _format_scope_summary(
    scopes: List[Dict[str, Any]],
    districts_map: Dict[str, str],
    talukas_map: Dict[str, str],
    shelters_map: Dict[str, str],
    teams_map: Dict[str, str],
    role: str,
) -> str:
    if role == "admin":
        return "Global (Division-wide)"
    if not scopes:
        if role == "authority":
            return "Division-wide (legacy)"
        return "Unassigned"
    parts: List[str] = []
    for s in scopes:
        if s.get("district_id"):
            parts.append(f"District: {districts_map.get(s['district_id'], s['district_id'][:8])}")
        if s.get("taluka_id"):
            parts.append(f"Taluka: {talukas_map.get(s['taluka_id'], s['taluka_id'][:8])}")
        if s.get("shelter_id"):
            parts.append(f"Shelter: {shelters_map.get(s['shelter_id'], s['shelter_id'][:8])}")
        if s.get("team_id"):
            parts.append(f"Team: {teams_map.get(s['team_id'], s['team_id'][:8])}")
    return ", ".join(parts[:3]) + (f" (+{len(parts) - 3})" if len(parts) > 3 else "")


def _fetch_last_sign_in_map(sb: Any) -> Dict[str, Optional[str]]:
    out: Dict[str, Optional[str]] = {}
    try:
        users = sb.auth.admin.list_users()
        for u in users or []:
            uid = str(getattr(u, "id", "") or "")
            if uid:
                last_at = getattr(u, "last_sign_in_at", None)
                out[uid] = str(last_at) if last_at else None
    except Exception:
        pass
    return out


class UsersListRequest(BaseModel):
    q: Optional[str] = None
    role: Optional[str] = None
    district_id: Optional[str] = None
    status: Optional[str] = None
    page: int = Field(1, ge=1)
    page_size: int = Field(20, ge=1, le=100)


class RoleChangeRequest(BaseModel):
    new_role: str
    reason: str = Field(..., min_length=3, max_length=300)
    confirm_text: Optional[str] = None


class ScopeEntryInput(BaseModel):
    district_id: Optional[str] = None
    taluka_id: Optional[str] = None
    shelter_id: Optional[str] = None
    team_id: Optional[str] = None


class ScopeUpdateRequest(BaseModel):
    scopes: List[ScopeEntryInput]
    reason: str = Field(..., min_length=3, max_length=300)


class StatusUpdateRequest(BaseModel):
    is_active: bool
    reason: str = Field(..., min_length=3, max_length=300)


class PasswordChangeRequest(BaseModel):
    new_password: str = Field(..., min_length=8, max_length=128)
    reason: str = Field(..., min_length=3, max_length=300)


class StaffCreateRequest(BaseModel):
    email: str = Field(..., min_length=5, max_length=160)
    full_name: str = Field(..., min_length=2, max_length=120)
    phone: str = Field(..., min_length=10, max_length=20)
    role: str = "officer"
    password: Optional[str] = None
    taluka_id: Optional[str] = None
    preferred_language: str = "mr"
    scopes: List[ScopeEntryInput] = Field(default_factory=list)
    reason: Optional[str] = None
    confirm_text: Optional[str] = None


@router.post("/create")
async def internal_create_user(
    payload: StaffCreateRequest,
    x_internal_token: Optional[str] = Header(None, alias="X-Internal-Token"),
):
    sb = _require_sb()
    actor_id = _verify_internal_actor(x_internal_token)
    _enforce_rate_limit(actor_id)
    actor = _load_actor_context(sb, actor_id)

    if not role_has_permission(actor["role"], "users.manage_roles"):
        raise HTTPException(
            status_code=403,
            detail="Forbidden: users.manage_roles permission required to add staff.",
        )

    new_role = (payload.role or "officer").strip()
    if new_role not in ALL_ROLES:
        raise HTTPException(status_code=400, detail="Invalid target role.")

    if not can_manage_role(actor["role"], new_role):
        raise HTTPException(
            status_code=403,
            detail=f"Forbidden: role '{actor['role']}' cannot create user with role '{new_role}'.",
        )

    if new_role == "admin" and (payload.confirm_text or "").strip() != "MAKE ADMIN":
        raise HTTPException(
            status_code=400,
            detail="Creating an admin account requires typing exact confirmation: MAKE ADMIN.",
        )

    email = (payload.email or "").strip().lower()
    if "@" not in email or "." not in email.split("@", 1)[-1]:
        raise HTTPException(status_code=400, detail="Please enter a valid email address.")

    full_name = (payload.full_name or "").strip()
    if len(full_name) < 2:
        raise HTTPException(status_code=400, detail="Full name must be at least 2 characters.")

    try:
        norm_phone = to_e164_in(payload.phone)
    except SmsError:
        raise HTTPException(
            status_code=400,
            detail="Please enter a valid Indian mobile number (+91XXXXXXXXXX).",
        )

    lang = (payload.preferred_language or "mr").strip().lower()
    if lang not in ("mr", "en"):
        raise HTTPException(status_code=400, detail="Preferred language must be 'mr' or 'en'.")

    raw_password = (payload.password or "").strip()
    generated_pwd: Optional[str] = None
    if raw_password:
        if len(raw_password) < 8:
            raise HTTPException(
                status_code=400,
                detail="Password must be at least 8 characters.",
            )
        effective_password = raw_password
    else:
        generated_pwd = f"Do!{secrets.token_urlsafe(10)}9a"
        effective_password = generated_pwd

    home_taluka_id = (payload.taluka_id or "").strip() or None
    if home_taluka_id:
        if home_taluka_id not in actor["taluka_district"]:
            raise HTTPException(status_code=400, detail="Selected home taluka does not exist.")
        if not actor["is_global"] and home_taluka_id not in actor["allowed_talukas"]:
            raise HTTPException(
                status_code=403,
                detail="Forbidden: selected home taluka is outside your assigned district scope.",
            )

    cleaned_scopes: List[Dict[str, Any]] = []
    for entry in payload.scopes:
        if not any([entry.district_id, entry.taluka_id, entry.shelter_id, entry.team_id]):
            continue
        if not actor["is_global"]:
            if entry.district_id and entry.district_id not in actor["allowed_districts"]:
                raise HTTPException(
                    status_code=403,
                    detail="Forbidden: cannot assign a district outside your scope.",
                )
            if entry.taluka_id and entry.taluka_id not in actor["allowed_talukas"]:
                raise HTTPException(
                    status_code=403,
                    detail="Forbidden: cannot assign a taluka outside your scope.",
                )
            if entry.shelter_id and actor["shelter_taluka"].get(entry.shelter_id) not in actor["allowed_talukas"]:
                raise HTTPException(
                    status_code=403,
                    detail="Forbidden: cannot assign a shelter outside your scope.",
                )
            if entry.team_id and actor["team_taluka"].get(entry.team_id) not in actor["allowed_talukas"]:
                raise HTTPException(
                    status_code=403,
                    detail="Forbidden: cannot assign a rescue team outside your scope.",
                )
        cleaned_scopes.append(
            {
                "district_id": entry.district_id or None,
                "taluka_id": entry.taluka_id or None,
                "shelter_id": entry.shelter_id or None,
                "team_id": entry.team_id or None,
                "created_by": actor_id,
            }
        )

    # Reject duplicate email or phone BEFORE creating Auth user to prevent orphaned Auth users
    try:
        auth_users = sb.auth.admin.list_users() or []
        for au in auth_users:
            if (getattr(au, "email", None) or "").strip().lower() == email:
                raise HTTPException(
                    status_code=409,
                    detail="An account with this email already exists. Open their profile in the directory to change role/scopes.",
                )
    except HTTPException:
        raise
    except Exception:
        pass

    existing_profiles = _safe_select_all(sb, "profiles", "id, phone")
    for ep in existing_profiles:
        if (ep.get("phone") or "").strip() == norm_phone:
            raise HTTPException(
                status_code=409,
                detail="This mobile phone number is already registered to another account.",
            )

    user_meta: Dict[str, Any] = {
        "full_name": full_name,
        "phone": norm_phone,
        "preferred_language": lang,
    }
    if home_taluka_id:
        user_meta["taluka_id"] = home_taluka_id

    try:
        created = sb.auth.admin.create_user(
            {
                "email": email,
                "password": effective_password,
                "email_confirm": True,
                "user_metadata": user_meta,
            }
        )
        new_uid = str(created.user.id)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Failed to create auth user: {exc}")

    now_iso = datetime.now(timezone.utc).isoformat()
    sb.table("profiles").upsert(
        {
            "id": new_uid,
            "full_name": full_name,
            "phone": norm_phone,
            "role": new_role,
            "taluka_id": home_taluka_id,
            "preferred_language": lang,
            "is_active": True,
            "role_changed_at": now_iso,
            "role_changed_by": actor_id,
        }
    ).execute()

    if cleaned_scopes:
        scope_rows = [{"user_id": new_uid, **s} for s in cleaned_scopes]
        sb.table("staff_scopes").insert(scope_rows).execute()

    reason_text = (payload.reason or "").strip()[:300] or f"Created {new_role} account via directory"
    sb.table("audit_logs").insert(
        {
            "user_id": actor_id,
            "action": "user.created",
            "entity": "profile",
            "entity_id": new_uid,
            "details": {
                "role": new_role,
                "masked_phone": mask_phone_number(norm_phone),
                "scopes_count": len(cleaned_scopes),
                "reason": reason_text,
                "actor_role": actor["role"],
            },
        }
    ).execute()

    return {
        "ok": True,
        "user_id": new_uid,
        "email": email,
        "role": new_role,
        "temporary_password": generated_pwd,
    }


@router.post("/list")
async def internal_list_users(
    payload: UsersListRequest,
    x_internal_token: Optional[str] = Header(None, alias="X-Internal-Token"),
):
    sb = _require_sb()
    actor_id = _verify_internal_actor(x_internal_token)
    actor = _load_actor_context(sb, actor_id)

    can_read = role_has_permission(actor["role"], "users.view") or actor["role"] == "officer"
    if not can_read:
        raise HTTPException(
            status_code=403,
            detail="Forbidden: users.view permission required.",
        )

    profiles = _safe_select_all(
        sb,
        "profiles",
        "id, full_name, phone, role, taluka_id, is_active, suspended_reason, role_changed_at, created_at",
    )
    all_scopes = _safe_select_all(
        sb,
        "staff_scopes",
        "id, user_id, district_id, taluka_id, shelter_id, team_id, created_at",
    )
    districts = _safe_select_all(sb, "districts", "id, name")
    talukas = _safe_select_all(sb, "talukas", "id, name, district_id")
    shelters = _safe_select_all(sb, "shelters", "id, name")
    teams = _safe_select_all(sb, "rescue_teams", "id, name")

    districts_map = {d["id"]: d["name"] for d in districts}
    talukas_map = {t["id"]: t["name"] for t in talukas}
    taluka_district = {t["id"]: t.get("district_id") for t in talukas}
    shelters_map = {s["id"]: s["name"] for s in shelters}
    teams_map = {t["id"]: t["name"] for t in teams}

    scopes_by_user: Dict[str, List[Dict[str, Any]]] = defaultdict(list)
    for sc in all_scopes:
        scopes_by_user[sc["user_id"]].append(sc)

    last_login_map = _fetch_last_sign_in_map(sb)

    q_clean = (payload.q or "").strip().lower()
    q_digits = "".join(c for c in q_clean if c.isdigit())

    filtered: List[Dict[str, Any]] = []
    for p in profiles:
        target_role = str(p.get("role") or "citizen")
        # Authority & officer NEVER see admins
        if actor["role"] != "admin" and target_role == "admin":
            continue

        u_scopes = scopes_by_user.get(p["id"], [])
        if not _user_in_actor_scope(actor, p, u_scopes):
            continue

        if payload.role and payload.role != "all" and target_role != payload.role:
            continue

        is_act = p.get("is_active") is not False
        if payload.status == "active" and not is_act:
            continue
        if payload.status == "suspended" and is_act:
            continue

        if payload.district_id and payload.district_id != "all":
            home_dist = taluka_district.get(p.get("taluka_id") or "")
            scope_dists = {
                s.get("district_id") or taluka_district.get(s.get("taluka_id") or "")
                for s in u_scopes
            }
            if payload.district_id != home_dist and payload.district_id not in scope_dists:
                continue

        if q_clean:
            name_match = q_clean in (p.get("full_name") or "").lower()
            raw_digits = "".join(c for c in str(p.get("phone") or "") if c.isdigit())
            phone_match = bool(q_digits and q_digits in raw_digits)
            if not name_match and not phone_match:
                continue

        filtered.append(
            {
                "id": p["id"],
                "full_name": p.get("full_name") or "User",
                "masked_phone": mask_phone_number(p.get("phone")),
                "role": target_role,
                "taluka_id": p.get("taluka_id"),
                "home_taluka_name": talukas_map.get(p.get("taluka_id") or "", ""),
                "is_active": is_act,
                "suspended_reason": p.get("suspended_reason"),
                "scope_summary": _format_scope_summary(
                    u_scopes, districts_map, talukas_map, shelters_map, teams_map, target_role
                ),
                "scopes": u_scopes,
                "last_sign_in_at": last_login_map.get(p["id"]),
                "created_at": p.get("created_at"),
            }
        )

    filtered.sort(key=lambda r: str(r.get("created_at") or ""), reverse=True)
    total = len(filtered)
    start = (payload.page - 1) * payload.page_size
    end = start + payload.page_size
    page_items = filtered[start:end]

    return {
        "users": page_items,
        "total": total,
        "page": payload.page,
        "page_size": payload.page_size,
        "read_only": not role_has_permission(actor["role"], "users.manage_roles"),
        "can_reveal_phone": actor["role"] == "admin",
        "actor_role": actor["role"],
    }


@router.get("/{target_id}")
async def internal_get_user_detail(
    target_id: str,
    x_internal_token: Optional[str] = Header(None, alias="X-Internal-Token"),
):
    sb = _require_sb()
    actor_id = _verify_internal_actor(x_internal_token)
    actor = _load_actor_context(sb, actor_id)

    can_read = role_has_permission(actor["role"], "users.view") or actor["role"] == "officer"
    if not can_read:
        raise HTTPException(status_code=403, detail="Forbidden: users.view permission required.")

    prof_res = (
        sb.table("profiles")
        .select(
            "id, full_name, phone, role, taluka_id, preferred_language, is_active, suspended_reason, role_changed_at, role_changed_by, created_at"
        )
        .eq("id", target_id)
        .maybe_single()
        .execute()
    )
    prof = prof_res.data if prof_res else None
    if not prof:
        raise HTTPException(status_code=404, detail="User not found.")

    target_role = str(prof.get("role") or "citizen")
    if actor["role"] != "admin" and target_role == "admin":
        raise HTTPException(status_code=403, detail="Forbidden: cannot view admin accounts.")

    all_scopes = _safe_select_all(
        sb,
        "staff_scopes",
        "id, user_id, district_id, taluka_id, shelter_id, team_id, created_by, created_at",
    )
    user_scopes = [s for s in all_scopes if s.get("user_id") == target_id]

    if not _user_in_actor_scope(actor, prof, user_scopes):
        raise HTTPException(status_code=403, detail="Forbidden: user is outside your assigned scope.")

    districts = _safe_select_all(sb, "districts", "id, name")
    talukas = _safe_select_all(sb, "talukas", "id, name, district_id")
    shelters = _safe_select_all(sb, "shelters", "id, name, taluka_id")
    teams = _safe_select_all(sb, "rescue_teams", "id, name, taluka_id")
    districts_map = {d["id"]: d["name"] for d in districts}
    talukas_map = {t["id"]: t["name"] for t in talukas}
    shelters_map = {s["id"]: s["name"] for s in shelters}
    teams_map = {t["id"]: t["name"] for t in teams}

    # Recent audit entries mentioning this user (either as entity_id or actor user_id)
    audit_rows = _safe_select_all(
        sb,
        "audit_logs",
        "id, user_id, action, entity, entity_id, details, created_at",
    )
    recent_audit = [
        {
            "id": a["id"],
            "user_id": a.get("user_id"),
            "action": a.get("action"),
            "entity": a.get("entity"),
            "entity_id": a.get("entity_id"),
            "details": _sanitize_audit_details(a.get("details")),
            "created_at": a.get("created_at"),
        }
        for a in audit_rows
        if a.get("entity_id") == target_id or a.get("user_id") == target_id
    ]
    recent_audit.sort(key=lambda r: str(r.get("created_at") or ""), reverse=True)

    # Assigned tasks count (safe fallback before 011_tasks.sql is applied)
    assigned_tasks_count = 0
    try:
        t_rows = _safe_select_all(sb, "tasks", "id, assigned_to, status")
        assigned_tasks_count = sum(
            1
            for t in t_rows
            if t.get("assigned_to") == target_id
            and t.get("status") not in ("cancelled", "done")
        )
    except Exception:
        assigned_tasks_count = 0

    last_login_map = _fetch_last_sign_in_map(sb)

    # Scope options filtered to what actor can assign
    avail_districts = (
        districts
        if actor["is_global"]
        else [d for d in districts if d["id"] in actor["allowed_districts"]]
    )
    avail_talukas = (
        talukas
        if actor["is_global"]
        else [t for t in talukas if t["id"] in actor["allowed_talukas"]]
    )
    avail_shelters = (
        shelters
        if actor["is_global"]
        else [s for s in shelters if s.get("taluka_id") in actor["allowed_talukas"]]
    )
    avail_teams = (
        teams
        if actor["is_global"]
        else [t for t in teams if t.get("taluka_id") in actor["allowed_talukas"]]
    )

    return {
        "user": {
            "id": prof["id"],
            "full_name": prof.get("full_name") or "User",
            "masked_phone": mask_phone_number(prof.get("phone")),
            "role": target_role,
            "taluka_id": prof.get("taluka_id"),
            "home_taluka_name": talukas_map.get(prof.get("taluka_id") or "", ""),
            "preferred_language": prof.get("preferred_language") or "mr",
            "is_active": prof.get("is_active") is not False,
            "suspended_reason": prof.get("suspended_reason"),
            "role_changed_at": prof.get("role_changed_at"),
            "role_changed_by": prof.get("role_changed_by"),
            "created_at": prof.get("created_at"),
            "last_sign_in_at": last_login_map.get(target_id),
            "scope_summary": _format_scope_summary(
                user_scopes, districts_map, talukas_map, shelters_map, teams_map, target_role
            ),
        },
        "scopes": user_scopes,
        "audit": recent_audit[:25],
        "assigned_tasks_count": assigned_tasks_count,
        "scope_options": {
            "districts": avail_districts,
            "talukas": avail_talukas,
            "shelters": avail_shelters,
            "teams": avail_teams,
        },
        "permissions": {
            "can_manage_roles": role_has_permission(actor["role"], "users.manage_roles")
            and target_id != actor_id
            and (actor["role"] == "admin" or ROLE_RANK.get(target_role, 0) < ROLE_RANK.get(actor["role"], 0)),
            "can_suspend": role_has_permission(actor["role"], "users.suspend")
            and target_id != actor_id
            and (actor["role"] == "admin" or ROLE_RANK.get(target_role, 0) < ROLE_RANK.get(actor["role"], 0)),
            "can_change_password": (actor["role"] == "admin")
            or (
                actor["role"] == "authority"
                and role_has_permission(actor["role"], "users.manage_roles")
                and target_id != actor_id
                and ROLE_RANK.get(target_role, 0) < ROLE_RANK.get(actor["role"], 0)
            ),
            "can_reveal_phone": actor["role"] == "admin",
            "actor_role": actor["role"],
        },
    }


def _count_active_admins(sb: Any) -> int:
    rows = _safe_select_all(sb, "profiles", "id, role, is_active")
    return sum(
        1 for r in rows if r.get("role") == "admin" and r.get("is_active") is not False
    )


@router.post("/{target_id}/role")
async def internal_change_user_role(
    target_id: str,
    payload: RoleChangeRequest,
    x_internal_token: Optional[str] = Header(None, alias="X-Internal-Token"),
):
    sb = _require_sb()
    actor_id = _verify_internal_actor(x_internal_token)
    _enforce_rate_limit(actor_id)
    actor = _load_actor_context(sb, actor_id)

    if not role_has_permission(actor["role"], "users.manage_roles"):
        raise HTTPException(status_code=403, detail="Forbidden: users.manage_roles permission required.")

    if target_id == actor_id:
        raise HTTPException(status_code=400, detail="You cannot change your own role.")

    new_role = (payload.new_role or "").strip()
    if new_role not in ALL_ROLES:
        raise HTTPException(status_code=400, detail="Invalid target role.")

    if not can_manage_role(actor["role"], new_role):
        raise HTTPException(
            status_code=403,
            detail=f"Forbidden: role '{actor['role']}' cannot grant role '{new_role}'.",
        )

    if new_role == "admin" and (payload.confirm_text or "").strip() != "MAKE ADMIN":
        raise HTTPException(
            status_code=400,
            detail="Granting admin role requires typing exact confirmation: MAKE ADMIN.",
        )

    prof_res = (
        sb.table("profiles")
        .select("id, full_name, role, taluka_id, is_active, preferred_language")
        .eq("id", target_id)
        .maybe_single()
        .execute()
    )
    target = prof_res.data if prof_res else None
    if not target:
        raise HTTPException(status_code=404, detail="Target user not found.")

    old_role = str(target.get("role") or "citizen")

    # Authority cannot modify admins or fellow authorities
    if actor["role"] != "admin" and ROLE_RANK.get(old_role, 0) >= ROLE_RANK.get(actor["role"], 0):
        raise HTTPException(
            status_code=403,
            detail="Forbidden: cannot modify a user with equal or higher role.",
        )

    all_scopes = _safe_select_all(sb, "staff_scopes", "id, user_id, district_id, taluka_id, shelter_id, team_id")
    target_scopes = [s for s in all_scopes if s.get("user_id") == target_id]
    if not _user_in_actor_scope(actor, target, target_scopes):
        raise HTTPException(status_code=403, detail="Forbidden: user is outside your assigned district scope.")

    # Last active admin protection
    if old_role == "admin" and new_role != "admin" and _count_active_admins(sb) <= 1:
        raise HTTPException(
            status_code=409,
            detail="Cannot demote the last active admin account.",
        )

    reason = payload.reason.strip()
    now_iso = datetime.now(timezone.utc).isoformat()

    sb.table("profiles").update(
        {
            "role": new_role,
            "role_changed_at": now_iso,
            "role_changed_by": actor_id,
        }
    ).eq("id", target_id).execute()

    sb.table("audit_logs").insert(
        {
            "user_id": actor_id,
            "action": "user.role_changed",
            "entity": "profile",
            "entity_id": target_id,
            "details": {
                "before": {"role": old_role},
                "after": {"role": new_role},
                "reason": reason,
                "actor_role": actor["role"],
            },
        }
    ).execute()

    # In-app notification to target user
    try:
        sb.table("notifications").insert(
            {
                "alert_id": None,
                "user_id": target_id,
                "channel": "in_app",
                "language": target.get("preferred_language") or "mr",
                "status": "sent",
                "kind": "role_change",
                "title": "Role updated",
                "body": f"Your role was changed to {new_role}.",
                "link_href": "/dashboard",
            }
        ).execute()
    except Exception:
        # Gracefully tolerate mocks/environments without nullable notifications.alert_id
        pass

    return {"ok": True, "user_id": target_id, "old_role": old_role, "new_role": new_role}


@router.post("/{target_id}/scopes")
async def internal_update_user_scopes(
    target_id: str,
    payload: ScopeUpdateRequest,
    x_internal_token: Optional[str] = Header(None, alias="X-Internal-Token"),
):
    sb = _require_sb()
    actor_id = _verify_internal_actor(x_internal_token)
    _enforce_rate_limit(actor_id)
    actor = _load_actor_context(sb, actor_id)

    if not role_has_permission(actor["role"], "users.manage_roles"):
        raise HTTPException(status_code=403, detail="Forbidden: users.manage_roles permission required.")

    prof_res = (
        sb.table("profiles")
        .select("id, role, taluka_id")
        .eq("id", target_id)
        .maybe_single()
        .execute()
    )
    target = prof_res.data if prof_res else None
    if not target:
        raise HTTPException(status_code=404, detail="Target user not found.")

    target_role = str(target.get("role") or "citizen")
    if actor["role"] != "admin" and ROLE_RANK.get(target_role, 0) >= ROLE_RANK.get(actor["role"], 0):
        raise HTTPException(
            status_code=403,
            detail="Forbidden: cannot edit scopes for equal or higher roles.",
        )

    existing_scopes = [
        s
        for s in _safe_select_all(
            sb, "staff_scopes", "id, user_id, district_id, taluka_id, shelter_id, team_id"
        )
        if s.get("user_id") == target_id
    ]

    # Validate each requested scope row is non-empty and inside actor's own scope
    cleaned_rows: List[Dict[str, Any]] = []
    for entry in payload.scopes:
        has_any = any([entry.district_id, entry.taluka_id, entry.shelter_id, entry.team_id])
        if not has_any:
            continue
        if not actor["is_global"]:
            if entry.district_id and entry.district_id not in actor["allowed_districts"]:
                raise HTTPException(
                    status_code=403,
                    detail="Forbidden: cannot assign a district outside your scope.",
                )
            if entry.taluka_id and entry.taluka_id not in actor["allowed_talukas"]:
                raise HTTPException(
                    status_code=403,
                    detail="Forbidden: cannot assign a taluka outside your scope.",
                )
            if entry.shelter_id and actor["shelter_taluka"].get(entry.shelter_id) not in actor["allowed_talukas"]:
                raise HTTPException(
                    status_code=403,
                    detail="Forbidden: cannot assign a shelter outside your scope.",
                )
            if entry.team_id and actor["team_taluka"].get(entry.team_id) not in actor["allowed_talukas"]:
                raise HTTPException(
                    status_code=403,
                    detail="Forbidden: cannot assign a team outside your scope.",
                )
        cleaned_rows.append(
            {
                "user_id": target_id,
                "district_id": entry.district_id or None,
                "taluka_id": entry.taluka_id or None,
                "shelter_id": entry.shelter_id or None,
                "team_id": entry.team_id or None,
                "created_by": actor_id,
            }
        )

    sb.table("staff_scopes").delete().eq("user_id", target_id).execute()
    if cleaned_rows:
        sb.table("staff_scopes").insert(cleaned_rows).execute()

    before_summary = [
        {
            "district_id": s.get("district_id"),
            "taluka_id": s.get("taluka_id"),
            "shelter_id": s.get("shelter_id"),
            "team_id": s.get("team_id"),
        }
        for s in existing_scopes
    ]
    after_summary = [
        {
            "district_id": s.get("district_id"),
            "taluka_id": s.get("taluka_id"),
            "shelter_id": s.get("shelter_id"),
            "team_id": s.get("team_id"),
        }
        for s in cleaned_rows
    ]

    sb.table("audit_logs").insert(
        {
            "user_id": actor_id,
            "action": "user.scopes_updated",
            "entity": "profile",
            "entity_id": target_id,
            "details": {
                "before": {"scopes": before_summary},
                "after": {"scopes": after_summary},
                "reason": payload.reason.strip(),
                "actor_role": actor["role"],
            },
        }
    ).execute()

    return {"ok": True, "scopes": cleaned_rows}


@router.post("/{target_id}/status")
async def internal_update_user_status(
    target_id: str,
    payload: StatusUpdateRequest,
    x_internal_token: Optional[str] = Header(None, alias="X-Internal-Token"),
):
    sb = _require_sb()
    actor_id = _verify_internal_actor(x_internal_token)
    _enforce_rate_limit(actor_id)
    actor = _load_actor_context(sb, actor_id)

    if not role_has_permission(actor["role"], "users.suspend"):
        raise HTTPException(status_code=403, detail="Forbidden: users.suspend permission required.")

    if target_id == actor_id:
        raise HTTPException(status_code=400, detail="You cannot suspend or reactivate yourself.")

    prof_res = (
        sb.table("profiles")
        .select("id, role, taluka_id, is_active, suspended_reason")
        .eq("id", target_id)
        .maybe_single()
        .execute()
    )
    target = prof_res.data if prof_res else None
    if not target:
        raise HTTPException(status_code=404, detail="Target user not found.")

    target_role = str(target.get("role") or "citizen")
    if actor["role"] != "admin" and ROLE_RANK.get(target_role, 0) >= ROLE_RANK.get(actor["role"], 0):
        raise HTTPException(
            status_code=403,
            detail="Forbidden: cannot suspend or reactivate equal or higher roles.",
        )

    all_scopes = _safe_select_all(sb, "staff_scopes", "id, user_id, district_id, taluka_id, shelter_id, team_id")
    target_scopes = [s for s in all_scopes if s.get("user_id") == target_id]
    if not _user_in_actor_scope(actor, target, target_scopes):
        raise HTTPException(status_code=403, detail="Forbidden: user is outside your assigned district scope.")

    old_active = target.get("is_active") is not False
    if not payload.is_active and target_role == "admin" and _count_active_admins(sb) <= 1:
        raise HTTPException(
            status_code=409,
            detail="Cannot suspend the last active admin account.",
        )

    reason = payload.reason.strip()
    update_fields = {
        "is_active": payload.is_active,
        "suspended_reason": None if payload.is_active else reason,
    }
    sb.table("profiles").update(update_fields).eq("id", target_id).execute()

    # Revoke active sessions immediately when suspending using Supabase admin API
    if not payload.is_active:
        try:
            sb.auth.admin.sign_out(target_id)
        except Exception:
            pass

    sb.table("audit_logs").insert(
        {
            "user_id": actor_id,
            "action": "user.suspended" if not payload.is_active else "user.reactivated",
            "entity": "profile",
            "entity_id": target_id,
            "details": {
                "before": {
                    "is_active": old_active,
                    "suspended_reason": target.get("suspended_reason"),
                },
                "after": {
                    "is_active": payload.is_active,
                    "suspended_reason": None if payload.is_active else reason,
                },
                "reason": reason,
                "actor_role": actor["role"],
            },
        }
    ).execute()

    return {"ok": True, "user_id": target_id, "is_active": payload.is_active}


@router.post("/{target_id}/password")
async def internal_change_user_password(
    target_id: str,
    payload: PasswordChangeRequest,
    x_internal_token: Optional[str] = Header(None, alias="X-Internal-Token"),
):
    sb = _require_sb()
    actor_id = _verify_internal_actor(x_internal_token)
    _enforce_rate_limit(actor_id)
    actor = _load_actor_context(sb, actor_id)

    if actor["role"] not in ("admin", "authority") or not role_has_permission(
        actor["role"], "users.manage_roles"
    ):
        raise HTTPException(
            status_code=403,
            detail="Forbidden: only admin or authority can change user passwords.",
        )

    new_password = (payload.new_password or "").strip()
    if len(new_password) < 8:
        raise HTTPException(
            status_code=400,
            detail="New password must be at least 8 characters.",
        )

    prof_res = (
        sb.table("profiles")
        .select("id, full_name, role, taluka_id, preferred_language")
        .eq("id", target_id)
        .maybe_single()
        .execute()
    )
    target = prof_res.data if prof_res else None
    if not target:
        raise HTTPException(status_code=404, detail="Target user not found.")

    target_role = str(target.get("role") or "citizen")
    if actor["role"] != "admin":
        if target_id == actor_id:
            raise HTTPException(
                status_code=403,
                detail="Forbidden: authority cannot reset own password from directory.",
            )
        if ROLE_RANK.get(target_role, 0) >= ROLE_RANK.get(actor["role"], 0):
            raise HTTPException(
                status_code=403,
                detail="Forbidden: cannot change password for equal or higher roles.",
            )
        all_scopes = _safe_select_all(
            sb, "staff_scopes", "id, user_id, district_id, taluka_id, shelter_id, team_id"
        )
        target_scopes = [s for s in all_scopes if s.get("user_id") == target_id]
        if not _user_in_actor_scope(actor, target, target_scopes):
            raise HTTPException(
                status_code=403,
                detail="Forbidden: user is outside your assigned district scope.",
            )

    try:
        sb.auth.admin.update_user_by_id(target_id, {"password": new_password})
    except Exception as exc:
        raise HTTPException(
            status_code=400,
            detail=f"Failed to update password in Supabase Auth: {exc}",
        )

    reason = payload.reason.strip()
    sb.table("audit_logs").insert(
        {
            "user_id": actor_id,
            "action": "user.password_changed",
            "entity": "profile",
            "entity_id": target_id,
            "details": {
                "target_role": target_role,
                "reason": reason,
                "actor_role": actor["role"],
                "self_reset": target_id == actor_id,
            },
        }
    ).execute()

    try:
        sb.table("notifications").insert(
            {
                "alert_id": None,
                "user_id": target_id,
                "channel": "in_app",
                "language": target.get("preferred_language") or "mr",
                "status": "sent",
                "kind": "role_change",
                "title": "Password updated",
                "body": "Your DisasterOps account password was updated by an administrator.",
                "link_href": "/dashboard",
            }
        ).execute()
    except Exception:
        pass

    return {"ok": True, "user_id": target_id}


@router.post("/{target_id}/reveal-phone")
async def internal_reveal_user_phone(
    target_id: str,
    x_internal_token: Optional[str] = Header(None, alias="X-Internal-Token"),
):
    sb = _require_sb()
    actor_id = _verify_internal_actor(x_internal_token)
    _enforce_rate_limit(actor_id)
    actor = _load_actor_context(sb, actor_id)

    if actor["role"] != "admin":
        raise HTTPException(
            status_code=403,
            detail="Forbidden: only admin can reveal full phone numbers.",
        )

    prof_res = (
        sb.table("profiles")
        .select("id, phone")
        .eq("id", target_id)
        .maybe_single()
        .execute()
    )
    target = prof_res.data if prof_res else None
    if not target:
        raise HTTPException(status_code=404, detail="Target user not found.")

    sb.table("audit_logs").insert(
        {
            "user_id": actor_id,
            "action": "user.phone_revealed",
            "entity": "profile",
            "entity_id": target_id,
            "details": {
                "actor_role": actor["role"],
                "note": "Admin viewed unmasked contact phone",
            },
        }
    ).execute()

    return {"phone": target.get("phone") or ""}


@router.get("/internal-audit/shelter-occupancy")
async def internal_shelter_occupancy_logs(
    shelter_ids: str = "",
    x_internal_token: Optional[str] = Header(None, alias="X-Internal-Token"),
):
    sb = _require_sb()
    actor_id = _verify_internal_actor(x_internal_token)
    actor = _load_actor_context(sb, actor_id)
    if not (
        role_has_permission(actor["role"], "shelters.update_occupancy")
        or role_has_permission(actor["role"], "shelters.manage")
    ):
        raise HTTPException(status_code=403, detail="Forbidden")

    requested_ids = {s.strip() for s in shelter_ids.split(",") if s.strip()}
    shelters = _safe_select_all(sb, "shelters", "id, name, taluka_id")
    shelter_map = {s["id"]: s for s in shelters}

    allowed_ids: Set[str] = set()
    for sid, s in shelter_map.items():
        if requested_ids and sid not in requested_ids:
            continue
        if actor["is_global"] or sid in actor["allowed_shelters"] or s.get("taluka_id") in actor["allowed_talukas"]:
            allowed_ids.add(sid)

    audit_rows = _safe_select_all(
        sb,
        "audit_logs",
        "id, user_id, action, entity_id, details, created_at",
    )
    profs = _safe_select_all(sb, "profiles", "id, full_name")
    prof_map = {p["id"]: p.get("full_name") or "Staff" for p in profs}

    matched = [
        r
        for r in audit_rows
        if r.get("action") == "shelter.occupancy_adjusted" and r.get("entity_id") in allowed_ids
    ]
    matched.sort(key=lambda r: str(r.get("created_at") or ""), reverse=True)

    return {
        "logs": [
            {
                "id": r["id"],
                "shelter_id": r["entity_id"],
                "shelter_name": shelter_map.get(r["entity_id"], {}).get("name", "Shelter"),
                "actor_name": prof_map.get(r.get("user_id") or "", "Staff"),
                "delta": (r.get("details") or {}).get("delta", 0),
                "note": (r.get("details") or {}).get("note"),
                "created_at": r.get("created_at"),
            }
            for r in matched[:30]
        ]
    }


@router.get("/internal-audit/logs")
async def internal_list_audit_logs(
    action: str = "",
    entity: str = "",
    limit: int = 50,
    x_internal_token: Optional[str] = Header(None, alias="X-Internal-Token"),
):
    sb = _require_sb()
    actor_id = _verify_internal_actor(x_internal_token)
    actor = _load_actor_context(sb, actor_id)
    if not role_has_permission(actor["role"], "audit.view"):
        raise HTTPException(
            status_code=403,
            detail="Forbidden: audit.view permission required.",
        )

    safe_limit = max(1, min(limit, 100))
    audit_rows = _safe_select_all(
        sb,
        "audit_logs",
        "id, user_id, action, entity, entity_id, details, created_at",
    )
    profs = _safe_select_all(sb, "profiles", "id, full_name, role")
    prof_map = {p["id"]: p for p in profs}

    action_q = action.strip().lower()
    entity_q = entity.strip().lower()

    out: List[Dict[str, Any]] = []
    for row in sorted(audit_rows, key=lambda r: str(r.get("created_at") or ""), reverse=True):
        actor_prof = prof_map.get(row.get("user_id") or "")
        # Authority does not inspect admin-only PII reveal logs unless themselves admin
        if actor["role"] != "admin":
            if actor_prof and actor_prof.get("role") == "admin":
                continue
            if row.get("action") == "user.phone_revealed":
                continue
        if action_q and action_q not in str(row.get("action") or "").lower():
            continue
        if entity_q and entity_q not in str(row.get("entity") or "").lower():
            continue

        out.append(
            {
                "id": row["id"],
                "action": row.get("action"),
                "entity": row.get("entity"),
                "entity_id": row.get("entity_id"),
                "actor_name": (actor_prof or {}).get("full_name") or "System",
                "actor_role": (actor_prof or {}).get("role") or "system",
                "details": _sanitize_audit_details(row.get("details") or {}),
                "created_at": row.get("created_at"),
            }
        )
        if len(out) >= safe_limit:
            break

    return {"logs": out}
