"""
Feature assembly for the DisasterOps prediction engine.
Performs single-batch DB queries (no per-taluka DB calls inside loops) and fetches
recent USGS earthquake events with graceful failure fallback.
"""

import logging
from collections import defaultdict
from datetime import datetime, timedelta, timezone
from typing import Any, Callable, Dict, List, Optional, Tuple
from zoneinfo import ZoneInfo

import httpx

from . import config

logger = logging.getLogger("disasterops_api.prediction.features")
IST = ZoneInfo("Asia/Kolkata")


async def fetch_usgs_earthquakes(now_utc: datetime) -> Tuple[List[Dict[str, Any]], bool]:
    """
    Fetch recent earthquakes from USGS GeoJSON API within the Pune Division bounding box.
    Returns (events_list, usgs_unavailable_flag).
    """
    start_time = (now_utc - timedelta(days=config.EARTHQUAKE_LOOKBACK_DAYS)).strftime(
        "%Y-%m-%dT%H:%M:%S"
    )
    params = {
        "format": "geojson",
        "starttime": start_time,
        "minmagnitude": config.EARTHQUAKE_MIN_MAGNITUDE,
        **config.EARTHQUAKE_BBOX,
    }

    try:
        async with httpx.AsyncClient(timeout=15.0) as client:
            resp = await client.get(config.EARTHQUAKE_USGS_URL, params=params)
            resp.raise_for_status()
            payload = resp.json()

        events: List[Dict[str, Any]] = []
        for feat in payload.get("features") or []:
            props = feat.get("properties") or {}
            geom = feat.get("geometry") or {}
            coords = geom.get("coordinates") or []
            usgs_id = feat.get("id")
            if not usgs_id or len(coords) < 2:
                continue

            time_ms = props.get("time")
            if time_ms is None:
                continue
            ev_dt = datetime.fromtimestamp(time_ms / 1000.0, tz=timezone.utc)
            mag = props.get("mag")
            if mag is None:
                continue

            events.append(
                {
                    "usgs_id": str(usgs_id),
                    "event_time": ev_dt.isoformat(),
                    "magnitude": float(mag),
                    "depth_km": float(coords[2]) if len(coords) > 2 and coords[2] is not None else None,
                    "lon": float(coords[0]),
                    "lat": float(coords[1]),
                    "place": props.get("place") or "",
                    "fetched_at": now_utc.isoformat(),
                    "age_hours": (now_utc - ev_dt).total_seconds() / 3600.0,
                }
            )
        return events, False
    except Exception as exc:
        logger.warning(f"USGS earthquake fetch failed (continuing with base scores): {exc}")
        return [], True


def _compute_days_since_rain(
    taluka_id: str,
    today_ist_date,
    daily_by_taluka: Dict[str, List[Dict[str, Any]]],
    hourly_by_taluka: Dict[str, List[Dict[str, Any]]],
) -> Tuple[int, bool]:
    """
    Compute days since daily rainfall exceeded FIRE_RAIN_DAY_THRESHOLD_MM.
    Uses weather_daily_history first; falls back to hourly weather_snapshots.
    Returns (days_since_rain, fallback_used).
    """
    daily_rows = daily_by_taluka.get(taluka_id) or []
    if daily_rows:
        # Sorted date descending
        for row in daily_rows:
            rain = row.get("rain_sum_mm")
            if rain is not None and float(rain) > config.FIRE_RAIN_DAY_THRESHOLD_MM:
                ev_date = datetime.fromisoformat(row["date"]).date()
                return max(0, (today_ist_date - ev_date).days), False
        # Have history rows but none > threshold in lookback window
        oldest_date = datetime.fromisoformat(daily_rows[-1]["date"]).date()
        return max(len(daily_rows), (today_ist_date - oldest_date).days + 1), False

    # Fallback: aggregate hourly snapshots by IST date
    hourly_rows = hourly_by_taluka.get(taluka_id) or []
    if hourly_rows:
        daily_sums: Dict[Any, float] = defaultdict(float)
        for hr in hourly_rows:
            fc = hr.get("forecast_for")
            rain = hr.get("rain_mm")
            if not fc:
                continue
            dt = datetime.fromisoformat(fc.replace("Z", "+00:00")).astimezone(IST)
            if dt <= datetime.now(IST) and rain is not None:
                daily_sums[dt.date()] += float(rain)
        if daily_sums:
            for d_key in sorted(daily_sums.keys(), reverse=True):
                if daily_sums[d_key] > config.FIRE_RAIN_DAY_THRESHOLD_MM:
                    return max(0, (today_ist_date - d_key).days), True
            return max(len(daily_sums), 3), True

    return config.FIRE_DEFAULT_DRY_DAYS, True


def _compute_pressure_drop_24h(
    hourly_rows: List[Dict[str, Any]], now_utc: datetime
) -> float:
    """
    Compute 24h surface pressure drop (hPa): max pressure in past 24h minus min
    pressure in current/next 24h, clamped >= 0.
    """
    past_pressures: List[float] = []
    upcoming_pressures: List[float] = []
    past_cutoff = now_utc - timedelta(hours=24)
    future_cutoff = now_utc + timedelta(hours=24)

    for hr in hourly_rows:
        p = hr.get("pressure_hpa")
        fc = hr.get("forecast_for")
        if p is None or not fc:
            continue
        dt = datetime.fromisoformat(fc.replace("Z", "+00:00"))
        p_val = float(p)
        if past_cutoff <= dt <= now_utc:
            past_pressures.append(p_val)
        if now_utc <= dt <= future_cutoff:
            upcoming_pressures.append(p_val)

    if not past_pressures or not upcoming_pressures:
        return 0.0
    return round(max(0.0, max(past_pressures) - min(upcoming_pressures)), 2)


async def build_all_taluka_features(
    supabase,
    fetch_quakes_fn: Optional[Callable[[datetime], Any]] = None,
) -> Tuple[List[Dict[str, Any]], List[str]]:
    """
    Batch-load all talukas + weather view + daily history + hourly pressure/rain
    + USGS earthquakes.
    Returns (ready_items, skipped_taluka_names).
    Each ready item is {"taluka": {...}, "features": {...}}.
    """
    now_utc = datetime.now(timezone.utc)
    today_ist = datetime.now(IST).date()

    # 1. One query for taluka_weather_latest (all 58 talukas joined with districts)
    view_res = supabase.table("taluka_weather_latest").select("*").execute()
    view_rows: List[Dict[str, Any]] = view_res.data or []

    # 2. One query for recent daily history (last 30 days)
    hist_cutoff = (today_ist - timedelta(days=30)).isoformat()
    hist_res = (
        supabase.table("weather_daily_history")
        .select("taluka_id, date, rain_sum_mm")
        .gte("date", hist_cutoff)
        .order("date", desc=True)
        .execute()
    )
    daily_by_taluka: Dict[str, List[Dict[str, Any]]] = defaultdict(list)
    for r in hist_res.data or []:
        daily_by_taluka[r["taluka_id"]].append(r)

    # 3. One query for recent/upcoming hourly snapshots (past 72h to +24h)
    snap_start = (now_utc - timedelta(hours=72)).isoformat()
    snap_end = (now_utc + timedelta(hours=24)).isoformat()
    snap_res = (
        supabase.table("weather_snapshots")
        .select("taluka_id, forecast_for, rain_mm, pressure_hpa, raw")
        .gte("forecast_for", snap_start)
        .lte("forecast_for", snap_end)
        .execute()
    )
    hourly_by_taluka: Dict[str, List[Dict[str, Any]]] = defaultdict(list)
    for r in snap_res.data or []:
        hourly_by_taluka[r["taluka_id"]].append(r)

    # 4. USGS earthquakes (single request) + upsert into earthquake_events
    quake_fetcher = fetch_quakes_fn or fetch_usgs_earthquakes
    quakes, usgs_unavailable = await quake_fetcher(now_utc)
    if quakes and not usgs_unavailable:
        upsert_rows = [
            {
                "usgs_id": q["usgs_id"],
                "event_time": q["event_time"],
                "magnitude": q["magnitude"],
                "depth_km": q["depth_km"],
                "lat": q["lat"],
                "lon": q["lon"],
                "place": q["place"],
                "fetched_at": q["fetched_at"],
            }
            for q in quakes
        ]
        try:
            supabase.table("earthquake_events").upsert(
                upsert_rows, on_conflict="usgs_id"
            ).execute()
        except Exception as exc:
            logger.warning(f"Failed upserting earthquake_events: {exc}")
    elif usgs_unavailable:
        # Try cached recent earthquake_events from DB if USGS failed
        try:
            eq_cutoff = (now_utc - timedelta(days=config.EARTHQUAKE_LOOKBACK_DAYS)).isoformat()
            db_eq = (
                supabase.table("earthquake_events")
                .select("*")
                .gte("event_time", eq_cutoff)
                .execute()
            )
            for q in db_eq.data or []:
                ev_dt = datetime.fromisoformat(q["event_time"].replace("Z", "+00:00"))
                quakes.append(
                    {
                        **q,
                        "magnitude": float(q["magnitude"]),
                        "age_hours": (now_utc - ev_dt).total_seconds() / 3600.0,
                    }
                )
        except Exception:
            pass

    # 5. Compute upstream ghat max rain_72h_mm per basin once per run
    basin_ghat_max_72h: Dict[str, float] = {}
    for row in view_rows:
        if row.get("is_ghat") and row.get("forecast_for") is not None:
            basin = row.get("river_basin") or ""
            if basin in config.FLOOD_UPSTREAM_BASINS:
                r72 = float(row.get("rain_72h_mm") or 0.0)
                if r72 > basin_ghat_max_72h.get(basin, 0.0):
                    basin_ghat_max_72h[basin] = r72

    ready_items: List[Dict[str, Any]] = []
    skipped_talukas: List[str] = []

    for row in view_rows:
        taluka_id = row["taluka_id"]
        taluka_name = row.get("taluka_name") or taluka_id

        # Skip talukas with no weather snapshots at all
        if row.get("forecast_for") is None:
            skipped_talukas.append(taluka_name)
            continue

        taluka_meta = {
            "id": taluka_id,
            "name": taluka_name,
            "district_id": row.get("district_id"),
            "district_name": row.get("district_name"),
            "lat": row.get("lat"),
            "lon": row.get("lon"),
            "is_ghat": bool(row.get("is_ghat", False)),
            "river_basin": row.get("river_basin") or "Other",
            "seismic_zone": row.get("seismic_zone") or "III",
            "elevation_m": int(row.get("elevation_m") or 0),
        }

        taluka_hourly = hourly_by_taluka.get(taluka_id) or []
        days_since_rain, dsr_fallback = _compute_days_since_rain(
            taluka_id, today_ist, daily_by_taluka, hourly_by_taluka
        )
        pressure_drop = _compute_pressure_drop_24h(taluka_hourly, now_utc)
        basin = taluka_meta["river_basin"]
        has_simulated = any(
            isinstance(hr.get("raw"), dict) and hr["raw"].get("simulated") is True
            for hr in taluka_hourly
        )

        features = {
            "rain_24h_mm": float(row.get("rain_24h_mm") or 0.0),
            "rain_72h_mm": float(row.get("rain_72h_mm") or 0.0),
            "forecast_rain_24h_mm": float(row.get("forecast_rain_24h_mm") or 0.0),
            "forecast_rain_72h_mm": float(row.get("forecast_rain_72h_mm") or 0.0),
            "max_gust_next_24h": row.get("max_gust_next_24h"),
            "max_temp_next_24h": row.get("max_temp_next_24h"),
            "min_humidity_next_24h": row.get("min_humidity_next_24h"),
            "soil_moisture": row.get("soil_moisture"),
            "pressure_hpa": row.get("pressure_hpa"),
            "pressure_drop_24h": pressure_drop,
            "upstream_ghat_rain_72h_mm": basin_ghat_max_72h.get(basin, 0.0),
            "days_since_rain": days_since_rain,
            "days_since_rain_fallback": dsr_fallback,
            "usgs_unavailable": usgs_unavailable,
            "recent_earthquakes": quakes,
            "simulated": has_simulated,
        }

        ready_items.append({"taluka": taluka_meta, "features": features})

    return ready_items, skipped_talukas
