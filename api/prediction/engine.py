"""
DisasterOps Prediction Engine Orchestrator & FastAPI Router.
Loads features, runs all 6 pure scorers per taluka, inserts predictions,
queues alert_events on upward escalation to high/critical, and cleans up >180d rows.
"""

import os
import hmac
import time
import logging
from datetime import datetime, timedelta, timezone
from typing import Any, Callable, Dict, List, Optional, Tuple

from fastapi import APIRouter, Header, HTTPException, status

from . import config
from .features import build_all_taluka_features
from .levels import is_level_higher, score_to_level
from .scorers import SCORERS

logger = logging.getLogger("disasterops_api.prediction.engine")

router = APIRouter(prefix="/predict", tags=["predictions"])

_supabase_client = None


def init_predict_router(supabase_client):
    global _supabase_client
    _supabase_client = supabase_client


def _get_supabase():
    if _supabase_client is None:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Supabase service client is not configured.",
        )
    return _supabase_client


def _sanitize_inputs_for_json(features: Dict[str, Any]) -> Dict[str, Any]:
    """Store concise, JSON-safe feature snapshot without huge quake raw lists."""
    snapshot = {
        k: v
        for k, v in features.items()
        if k != "recent_earthquakes" and (k != "simulated" or bool(v))
    }
    snapshot["recent_earthquakes_count"] = len(features.get("recent_earthquakes") or [])
    return snapshot


async def record_skipped_prediction_run(supabase, reason: str) -> Dict[str, Any]:
    now_iso = datetime.now(timezone.utc).isoformat()
    res = (
        supabase.table("prediction_runs")
        .insert(
            {
                "started_at": now_iso,
                "finished_at": now_iso,
                "status": "skipped",
                "predictions_created": 0,
                "alerts_queued": 0,
                "error": reason[:1000],
            }
        )
        .execute()
    )
    row = res.data[0] if res.data else {}
    return {
        "run_id": row.get("id"),
        "status": "skipped",
        "predictions_created": 0,
        "alerts_queued": 0,
        "error": reason,
    }


async def run_predictions(
    supabase,
    fetch_quakes_fn: Optional[Callable[[datetime], Any]] = None,
    *,
    ignore_alert_cooldown: bool = False,
    force_simulated_alerts: bool = False,
) -> Dict[str, Any]:
    """
    Execute a full rule-based prediction pass across all ready talukas.
    """
    started_at = datetime.now(timezone.utc)
    t0 = time.monotonic()

    # Create initial run row so predictions can reference run_id
    run_init = (
        supabase.table("prediction_runs")
        .insert(
            {
                "started_at": started_at.isoformat(),
                "status": "partial",
                "predictions_created": 0,
                "alerts_queued": 0,
            }
        )
        .execute()
    )
    run_id = run_init.data[0]["id"] if run_init.data else None

    try:
        # 1. Load previous latest levels (single query) before inserting new rows
        prev_res = (
            supabase.table("predictions_latest")
            .select("taluka_id, disaster_type, risk_level")
            .execute()
        )
        prev_levels: Dict[Tuple[str, str], str] = {
            (r["taluka_id"], r["disaster_type"]): r["risk_level"]
            for r in (prev_res.data or [])
        }

        # 2. Build features for all talukas in batch
        ready_items, skipped_talukas = await build_all_taluka_features(
            supabase, fetch_quakes_fn=fetch_quakes_fn
        )

        valid_from = started_at
        valid_until = started_at + timedelta(hours=config.PREDICTION_VALID_HOURS)

        prediction_rows: List[Dict[str, Any]] = []
        quake_escalated_keys = set()

        for item in ready_items:
            taluka = item["taluka"]
            features = item["features"]
            inputs_snapshot = _sanitize_inputs_for_json(features)

            for category in config.DISASTER_CATEGORIES:
                scorer = SCORERS[category]
                score, reason = scorer(features, taluka)
                level = score_to_level(score)
                is_info = category == "earthquake"

                if is_info:
                    zone = str(taluka.get("seismic_zone") or "III")
                    base_score = config.EARTHQUAKE_BASE_SCORES.get(
                        zone, config.EARTHQUAKE_BASE_SCORES["III"]
                    )
                    if score > base_score:
                        quake_escalated_keys.add((taluka["id"], category))

                prediction_rows.append(
                    {
                        "taluka_id": taluka["id"],
                        "disaster_type": category,
                        "risk_score": score,
                        "risk_level": level,
                        "reason": reason,
                        "is_informational": is_info,
                        "inputs": inputs_snapshot,
                        "horizon_hours": config.PREDICTION_HORIZON_HOURS,
                        "run_id": run_id,
                        "valid_from": valid_from.isoformat(),
                        "valid_until": valid_until.isoformat(),
                        "model_version": config.MODEL_VERSION,
                    }
                )

        # 3. Bulk insert predictions (chunks of 500)
        inserted_predictions: List[Dict[str, Any]] = []
        for i in range(0, len(prediction_rows), 500):
            chunk = prediction_rows[i : i + 500]
            ins = supabase.table("predictions").insert(chunk).execute()
            inserted_predictions.extend(ins.data or [])

        # 4. Evaluate alert outbox (high/critical AND higher than previous level)
        alert_rows: List[Dict[str, Any]] = []
        for pred in inserted_predictions:
            tid = pred["taluka_id"]
            dtype = pred["disaster_type"]
            new_level = pred["risk_level"]
            prev_level = prev_levels.get((tid, dtype))

            if new_level not in config.ALERT_ELIGIBLE_LEVELS:
                continue
            if not is_level_higher(new_level, prev_level):
                continue
            if dtype == "earthquake" and (tid, dtype) not in quake_escalated_keys:
                continue

            alert_rows.append(
                {
                    "prediction_id": pred["id"],
                    "taluka_id": tid,
                    "disaster_type": dtype,
                    "level": new_level,
                    "previous_level": prev_level,
                    "status": "pending",
                }
            )

        alerts_queued = 0
        for i in range(0, len(alert_rows), 500):
            chunk = alert_rows[i : i + 500]
            a_ins = supabase.table("alert_events").insert(chunk).execute()
            alerts_queued += len(a_ins.data or chunk)

        # 5. Retention: prune predictions older than 180 days
        cutoff_iso = (
            datetime.now(timezone.utc) - timedelta(days=config.PREDICTION_RETENTION_DAYS)
        ).isoformat()
        try:
            supabase.table("predictions").delete().lt("created_at", cutoff_iso).execute()
        except Exception as prune_err:
            logger.warning(f"Failed pruning old predictions: {prune_err}")

        if not ready_items:
            run_status = "failed"
            err_msg = "No talukas had weather data available."
        elif skipped_talukas:
            run_status = "partial"
            err_msg = f"Skipped {len(skipped_talukas)} taluka(s) without weather data: {', '.join(skipped_talukas[:10])}"
        else:
            run_status = "success"
            err_msg = None

        finished_at = datetime.now(timezone.utc)
        if run_id:
            supabase.table("prediction_runs").update(
                {
                    "finished_at": finished_at.isoformat(),
                    "status": run_status,
                    "predictions_created": len(inserted_predictions),
                    "alerts_queued": alerts_queued,
                    "error": err_msg,
                }
            ).eq("id", run_id).execute()

        # 6. Consume alert_events outbox to create alerts & notifications
        try:
            from api.alerts import process_alert_events
        except ImportError:
            from alerts import process_alert_events

        alert_summary: Dict[str, Any] = {}
        try:
            alert_summary = await process_alert_events(
                supabase,
                ignore_cooldown=ignore_alert_cooldown,
                is_simulated=force_simulated_alerts,
            )
        except Exception as alert_err:
            logger.error(f"Alert processing failed: {type(alert_err).__name__}: {alert_err}")
            alert_summary = {"error": str(alert_err)}

        duration = round(time.monotonic() - t0, 2)
        logger.info(
            f"Prediction run {run_id}: status={run_status}, predictions={len(inserted_predictions)}, alerts={alerts_queued}, duration={duration}s"
        )

        return {
            "run_id": run_id,
            "status": run_status,
            "talukas_scored": len(ready_items),
            "talukas_skipped": len(skipped_talukas),
            "predictions_created": len(inserted_predictions),
            "alerts_queued": alerts_queued,
            "alerts": alert_summary,
            "duration_seconds": duration,
            "error": err_msg,
        }

    except Exception as exc:
        logger.error(f"Prediction run {run_id} failed: {exc}")
        if run_id:
            supabase.table("prediction_runs").update(
                {
                    "finished_at": datetime.now(timezone.utc).isoformat(),
                    "status": "failed",
                    "error": str(exc)[:1000],
                }
            ).eq("id", run_id).execute()
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Prediction run failed: {exc}",
        )


@router.post("/run")
async def run_predict_endpoint(
    x_ingest_secret: Optional[str] = Header(None, alias="X-Ingest-Secret")
):
    """Trigger rule-based prediction run (protected by X-Ingest-Secret)."""
    expected_secret = os.getenv("INGEST_SECRET", "")
    if (
        not expected_secret
        or not x_ingest_secret
        or not hmac.compare_digest(
            x_ingest_secret.encode("utf-8"), expected_secret.encode("utf-8")
        )
    ):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or missing X-Ingest-Secret header.",
        )

    supabase = _get_supabase()
    return await run_predictions(supabase)


@router.post("/run-admin")
async def run_predict_admin_endpoint(authorization: Optional[str] = Header(None)):
    """Trigger rule-based prediction run from UI (authority and admin)."""
    supabase = _get_supabase()
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Missing Supabase Bearer token.",
        )
    token = authorization.split(" ", 1)[1].strip()

    try:
        user_res = supabase.auth.get_user(token)
        if not user_res or not user_res.user:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Invalid or expired Supabase session.",
            )
        user_id = str(user_res.user.id)
    except HTTPException:
        raise
    except Exception:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Failed to verify Supabase session.",
        )

    profile_res = (
        supabase.table("profiles")
        .select("role, is_active")
        .eq("id", user_id)
        .single()
        .execute()
    )
    prof_data = profile_res.data if profile_res else None
    if not prof_data or prof_data.get("is_active") is False:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Account suspended or missing.",
        )
    role = prof_data.get("role")
    if role not in ("authority", "admin"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Forbidden: authority or admin role required.",
        )

    return await run_predictions(supabase)
