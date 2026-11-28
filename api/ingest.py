import os
import hmac
import time
import math
import asyncio
import logging
from datetime import datetime, timezone, timedelta
from typing import Any, Dict, List, Optional, Tuple
from zoneinfo import ZoneInfo

import httpx
from fastapi import APIRouter, Header, HTTPException, status

try:
    from api.prediction.engine import run_predictions, record_skipped_prediction_run
except ImportError:
    from prediction.engine import run_predictions, record_skipped_prediction_run

logger = logging.getLogger("disasterops_api.ingest")

IST = ZoneInfo("Asia/Kolkata")
OPEN_METEO_FORECAST_URL = os.getenv(
    "OPEN_METEO_FORECAST_URL", "https://api.open-meteo.com/v1/forecast"
)
HOURLY_VARS = (
    "temperature_2m,relative_humidity_2m,precipitation,"
    "precipitation_probability,wind_speed_10m,wind_gusts_10m,"
    "surface_pressure,soil_moisture_0_to_1cm"
)
BATCH_SIZE = 10
MAX_RETRIES = 3
RETRY_BASE_SECONDS = 1.5
UPSERT_CHUNK_SIZE = 500

router = APIRouter(prefix="/ingest", tags=["ingestion"])

# Dependencies injected from api/main.py on startup/import
_supabase_client = None


def init_ingest_router(supabase_client):
    global _supabase_client
    _supabase_client = supabase_client


def _get_supabase():
    if _supabase_client is None:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Supabase service client is not configured.",
        )
    return _supabase_client


def _validate_float(value: Any, min_val: float, max_val: float) -> Optional[float]:
    if value is None:
        return None
    try:
        num = float(value)
    except (TypeError, ValueError):
        return None
    if math.isnan(num) or math.isinf(num) or num < min_val or num > max_val:
        return None
    return num


def _validate_int(value: Any, min_val: int, max_val: int) -> Optional[int]:
    if value is None:
        return None
    try:
        num = int(round(float(value)))
    except (TypeError, ValueError):
        return None
    if num < min_val or num > max_val:
        return None
    return num


def _parse_hourly_location(
    taluka_id: str,
    location_payload: Dict[str, Any],
    fetched_at_iso: str,
    now_ist: datetime,
) -> List[Dict[str, Any]]:
    hourly = location_payload.get("hourly")
    if not isinstance(hourly, dict):
        return []

    times = hourly.get("time") or []
    if not isinstance(times, list) or not times:
        return []

    temps = hourly.get("temperature_2m") or []
    humidities = hourly.get("relative_humidity_2m") or []
    precips = hourly.get("precipitation") or []
    precip_probs = hourly.get("precipitation_probability") or []
    winds = hourly.get("wind_speed_10m") or []
    gusts = hourly.get("wind_gusts_10m") or []
    pressures = hourly.get("surface_pressure") or []
    soils = hourly.get("soil_moisture_0_to_1cm") or []

    rows: List[Dict[str, Any]] = []
    for idx, time_str in enumerate(times):
        if not isinstance(time_str, str):
            continue
        try:
            dt_naive = datetime.fromisoformat(time_str)
            dt_ist = dt_naive.replace(tzinfo=IST) if dt_naive.tzinfo is None else dt_naive.astimezone(IST)
        except ValueError:
            continue

        def at(arr: list, i: int):
            return arr[i] if i < len(arr) else None

        temp_c = _validate_float(at(temps, idx), -10.0, 60.0)
        humidity = _validate_float(at(humidities, idx), 0.0, 100.0)
        rain_mm = _validate_float(at(precips, idx), 0.0, 500.0)
        precip_prob = _validate_int(at(precip_probs, idx), 0, 100)
        wind_kmh = _validate_float(at(winds, idx), 0.0, 350.0)
        wind_gust_kmh = _validate_float(at(gusts, idx), 0.0, 450.0)
        pressure_hpa = _validate_float(at(pressures, idx), 800.0, 1100.0)
        soil_moisture = _validate_float(at(soils, idx), 0.0, 1.0)

        rows.append(
            {
                "taluka_id": taluka_id,
                "fetched_at": fetched_at_iso,
                "forecast_for": dt_ist.isoformat(),
                "is_forecast": dt_ist > now_ist,
                "temp_c": temp_c,
                "humidity": humidity,
                "wind_kmh": wind_kmh,
                "wind_gust_kmh": wind_gust_kmh,
                "rain_mm": rain_mm,
                "precipitation_probability": precip_prob,
                "soil_moisture": soil_moisture,
                "pressure_hpa": pressure_hpa,
                "raw": {
                    "time": time_str,
                    "temperature_2m": at(temps, idx),
                    "relative_humidity_2m": at(humidities, idx),
                    "precipitation": at(precips, idx),
                    "precipitation_probability": at(precip_probs, idx),
                    "wind_speed_10m": at(winds, idx),
                    "wind_gusts_10m": at(gusts, idx),
                    "surface_pressure": at(pressures, idx),
                    "soil_moisture_0_to_1cm": at(soils, idx),
                },
            }
        )
    return rows


async def _fetch_batch_with_retry(
    client: httpx.AsyncClient,
    batch: List[Dict[str, Any]],
    forecast_url: str,
    max_retries: int = MAX_RETRIES,
    retry_base: float = RETRY_BASE_SECONDS,
) -> List[Dict[str, Any]]:
    lats = ",".join(str(t["lat"]) for t in batch)
    lons = ",".join(str(t["lon"]) for t in batch)
    params = {
        "latitude": lats,
        "longitude": lons,
        "hourly": HOURLY_VARS,
        "past_days": 3,
        "forecast_days": 3,
        "timezone": "Asia/Kolkata",
        "wind_speed_unit": "kmh",
    }

    last_err: Optional[Exception] = None
    for attempt in range(1, max_retries + 1):
        try:
            resp = await client.get(forecast_url, params=params)
            if resp.status_code != 200:
                raise RuntimeError(f"HTTP {resp.status_code}: {resp.text[:200]}")
            payload = resp.json()
            if isinstance(payload, dict):
                if payload.get("error"):
                    raise RuntimeError(f"Open-Meteo error: {payload.get('reason', payload)}")
                return [payload]
            if isinstance(payload, list):
                return payload
            raise RuntimeError("Unexpected Open-Meteo response type")
        except Exception as exc:
            last_err = exc
            if attempt < max_retries:
                backoff = retry_base * (2 ** (attempt - 1))
                logger.warning(
                    f"Batch fetch attempt {attempt}/{max_retries} failed ({exc}); retrying in {backoff:.1f}s"
                )
                await asyncio.sleep(backoff)

    raise RuntimeError(f"Batch failed after {max_retries} attempts: {last_err}")


async def aggregate_yesterday_daily_history(supabase) -> int:
    """
    Aggregate yesterday's (IST) hourly weather_snapshots per taluka and upsert into
    weather_daily_history so daily rainfall/temperature history stays current.
    """
    yesterday_ist = (datetime.now(IST) - timedelta(days=1)).date()
    start_ist = datetime(yesterday_ist.year, yesterday_ist.month, yesterday_ist.day, 0, 0, 0, tzinfo=IST)
    end_ist = start_ist + timedelta(days=1)

    res = (
        supabase.table("weather_snapshots")
        .select("taluka_id, temp_c, humidity, wind_kmh, rain_mm, raw")
        .gte("forecast_for", start_ist.isoformat())
        .lt("forecast_for", end_ist.isoformat())
        .execute()
    )
    rows = [
        r
        for r in (res.data or [])
        if not (isinstance(r.get("raw"), dict) and r["raw"].get("simulated") is True)
    ]
    if not rows:
        return 0

    by_taluka: Dict[str, List[Dict[str, Any]]] = {}
    for r in rows:
        by_taluka.setdefault(r["taluka_id"], []).append(r)

    daily_rows: List[Dict[str, Any]] = []
    for tid, items in by_taluka.items():
        rains = [float(x["rain_mm"]) for x in items if x.get("rain_mm") is not None]
        temps = [float(x["temp_c"]) for x in items if x.get("temp_c") is not None]
        winds = [float(x["wind_kmh"]) for x in items if x.get("wind_kmh") is not None]
        hums = [float(x["humidity"]) for x in items if x.get("humidity") is not None]

        daily_rows.append(
            {
                "taluka_id": tid,
                "date": yesterday_ist.isoformat(),
                "rain_sum_mm": round(sum(rains), 2) if rains else None,
                "temp_max_c": max(temps) if temps else None,
                "temp_min_c": min(temps) if temps else None,
                "wind_max_kmh": max(winds) if winds else None,
                "humidity_mean": round(sum(hums) / len(hums), 2) if hums else None,
            }
        )

    for i in range(0, len(daily_rows), UPSERT_CHUNK_SIZE):
        chunk = daily_rows[i : i + UPSERT_CHUNK_SIZE]
        supabase.table("weather_daily_history").upsert(
            chunk, on_conflict="taluka_id,date"
        ).execute()

    return len(daily_rows)


async def execute_ingestion_run(
    supabase,
    forecast_url: Optional[str] = None,
    url_override_for_batch: Optional[Dict[int, str]] = None,
    retry_base: float = RETRY_BASE_SECONDS,
    chain_predictions: bool = True,
) -> Dict[str, Any]:
    """
    Core ingestion pipeline.
    - Reads all talukas
    - Batches by 10 against Open-Meteo with 3x exponential backoff retry
    - Upserts weather_snapshots on (taluka_id, forecast_for)
    - Deletes snapshots older than 14 days
    - Records outcome in ingestion_runs
    """
    started_at = datetime.now(timezone.utc)
    t0 = time.monotonic()

    talukas_res = supabase.table("talukas").select("id, name, lat, lon").order("name").execute()
    talukas: List[Dict[str, Any]] = talukas_res.data or []

    if not talukas:
        run_row = {
            "started_at": started_at.isoformat(),
            "finished_at": datetime.now(timezone.utc).isoformat(),
            "status": "failed",
            "talukas_ok": 0,
            "talukas_failed": 0,
            "error": "No talukas found in database.",
        }
        ins = supabase.table("ingestion_runs").insert(run_row).execute()
        return {
            "run_id": ins.data[0]["id"] if ins.data else None,
            "status": "failed",
            "talukas_ok": 0,
            "talukas_failed": 0,
            "rows_upserted": 0,
            "duration_seconds": round(time.monotonic() - t0, 2),
            "error": "No talukas found in database.",
        }

    batches = [talukas[i : i + BATCH_SIZE] for i in range(0, len(talukas), BATCH_SIZE)]
    talukas_ok = 0
    talukas_failed = 0
    rows_upserted = 0
    batch_errors: List[str] = []

    now_ist = datetime.now(IST)
    fetched_at_iso = started_at.isoformat()
    base_url = forecast_url or OPEN_METEO_FORECAST_URL

    async with httpx.AsyncClient(timeout=30.0) as client:
        for batch_idx, batch in enumerate(batches):
            target_url = (
                url_override_for_batch.get(batch_idx, base_url)
                if url_override_for_batch
                else base_url
            )
            try:
                loc_results = await _fetch_batch_with_retry(
                    client, batch, target_url, retry_base=retry_base
                )
                if len(loc_results) != len(batch):
                    raise RuntimeError(
                        f"Expected {len(batch)} location payloads, received {len(loc_results)}"
                    )

                batch_rows: List[Dict[str, Any]] = []
                for taluka, loc_payload in zip(batch, loc_results):
                    parsed = _parse_hourly_location(
                        taluka["id"], loc_payload, fetched_at_iso, now_ist
                    )
                    if not parsed:
                        talukas_failed += 1
                        batch_errors.append(f"Empty hourly payload for taluka {taluka['name']}")
                    else:
                        talukas_ok += 1
                        batch_rows.extend(parsed)

                for i in range(0, len(batch_rows), UPSERT_CHUNK_SIZE):
                    chunk = batch_rows[i : i + UPSERT_CHUNK_SIZE]
                    supabase.table("weather_snapshots").upsert(
                        chunk, on_conflict="taluka_id,forecast_for"
                    ).execute()
                    rows_upserted += len(chunk)

            except Exception as exc:
                talukas_failed += len(batch)
                err_msg = f"Batch {batch_idx + 1}/{len(batches)}: {exc}"
                logger.error(err_msg)
                batch_errors.append(err_msg)

    # Prune snapshots older than 14 days
    cutoff_iso = (datetime.now(timezone.utc) - timedelta(days=14)).isoformat()
    try:
        supabase.table("weather_snapshots").delete().lt("forecast_for", cutoff_iso).execute()
    except Exception as prune_err:
        logger.warning(f"Failed pruning old snapshots: {prune_err}")

    if talukas_failed == 0 and talukas_ok > 0:
        run_status = "success"
    elif talukas_ok > 0:
        run_status = "partial"
    else:
        run_status = "failed"

    finished_at = datetime.now(timezone.utc)
    error_summary = "; ".join(batch_errors)[:1000] if batch_errors else None

    run_record = {
        "started_at": started_at.isoformat(),
        "finished_at": finished_at.isoformat(),
        "status": run_status,
        "talukas_ok": talukas_ok,
        "talukas_failed": talukas_failed,
        "error": error_summary,
    }
    ins_res = supabase.table("ingestion_runs").insert(run_record).execute()
    run_id = ins_res.data[0]["id"] if ins_res.data else None

    # Aggregate yesterday's hourly rows into weather_daily_history and chain predictions
    daily_history_upserted = 0
    prediction_summary: Optional[Dict[str, Any]] = None
    if chain_predictions:
        if run_status in ("success", "partial"):
            try:
                daily_history_upserted = await aggregate_yesterday_daily_history(supabase)
            except Exception as agg_err:
                logger.warning(f"Daily history aggregation failed: {agg_err}")
            try:
                prediction_summary = await run_predictions(supabase)
            except Exception as pred_err:
                logger.error(f"Chained prediction run failed: {pred_err}")
                prediction_summary = {"status": "failed", "error": str(pred_err)}
        else:
            prediction_summary = await record_skipped_prediction_run(
                supabase, f"Skipped because ingestion failed: {error_summary or 'no data'}"
            )

    duration = round(time.monotonic() - t0, 2)
    logger.info(
        f"Ingestion run {run_id} finished: status={run_status}, ok={talukas_ok}, failed={talukas_failed}, rows={rows_upserted}, duration={duration}s"
    )

    return {
        "run_id": run_id,
        "status": run_status,
        "talukas_ok": talukas_ok,
        "talukas_failed": talukas_failed,
        "rows_upserted": rows_upserted,
        "daily_history_upserted": daily_history_upserted,
        "prediction": prediction_summary,
        "duration_seconds": duration,
        "error": error_summary,
    }


@router.post("/run")
async def run_ingestion(x_ingest_secret: Optional[str] = Header(None, alias="X-Ingest-Secret")):
    """
    Trigger automated weather ingestion for all Pune Division talukas.
    Protected by constant-time verification of X-Ingest-Secret against INGEST_SECRET.
    """
    expected_secret = os.getenv("INGEST_SECRET", "")
    if (
        not expected_secret
        or not x_ingest_secret
        or not hmac.compare_digest(x_ingest_secret.encode("utf-8"), expected_secret.encode("utf-8"))
    ):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or missing X-Ingest-Secret header.",
        )

    supabase = _get_supabase()
    return await execute_ingestion_run(supabase)


def _verify_admin_or_authority_bearer(supabase, authorization: Optional[str]) -> str:
    """Verify Supabase Bearer token and require active admin or authority role."""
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
    return user_id


@router.post("/run-admin")
async def run_ingestion_admin(authorization: Optional[str] = Header(None)):
    """
    Trigger live Open-Meteo weather ingestion + chained predictions from the Admin/Authority UI.
    """
    supabase = _get_supabase()
    _verify_admin_or_authority_bearer(supabase, authorization)
    return await execute_ingestion_run(supabase, chain_predictions=True)


@router.get("/status")
async def get_ingestion_status(authorization: Optional[str] = Header(None)):
    """
    Return last 10 ingestion runs. Authority & Admin only.
    Verifies Supabase access token and checks role from profiles table server-side.
    """
    supabase = _get_supabase()
    _verify_admin_or_authority_bearer(supabase, authorization)

    runs_res = (
        supabase.table("ingestion_runs")
        .select("*")
        .order("started_at", desc=True)
        .limit(10)
        .execute()
    )
    return {"runs": runs_res.data or []}
