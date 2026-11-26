"""
Pure rule-based scorers for DisasterOps (6 disaster categories).
NO database or network access allowed in this module so unit tests and backtests
can call every scorer deterministically.
Signature: score_xxx(features: dict, taluka: dict) -> tuple[int, str]
"""

import math
from typing import Any, Dict, List, Optional, Tuple

from . import config
from .levels import clamp_score


def _lerp(value: float, in_min: float, in_max: float, out_min: int, out_max: int) -> int:
    if in_max <= in_min:
        return out_max
    ratio = (value - in_min) / (in_max - in_min)
    ratio = max(0.0, min(1.0, ratio))
    return clamp_score(out_min + ratio * (out_max - out_min))


def _num(val: Any, default: float = 0.0) -> float:
    if val is None:
        return default
    try:
        f = float(val)
        return default if (math.isnan(f) or math.isinf(f)) else f
    except (TypeError, ValueError):
        return default


def _opt_num(val: Any) -> Optional[float]:
    if val is None:
        return None
    try:
        f = float(val)
        return None if (math.isnan(f) or math.isinf(f)) else f
    except (TypeError, ValueError):
        return None


def haversine_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    r = 6371.0
    p1 = math.radians(lat1)
    p2 = math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2.0 * r * math.asin(min(1.0, math.sqrt(a)))


def score_heavy_rain(features: Dict[str, Any], taluka: Dict[str, Any]) -> Tuple[int, str]:
    forecast_24 = max(0.0, _num(features.get("forecast_rain_24h_mm"), 0.0))
    past_24 = max(0.0, _num(features.get("rain_24h_mm"), 0.0))
    peak_24 = max(forecast_24, past_24)
    source_label = "Forecast" if forecast_24 >= past_24 else "Observed"

    if peak_24 < config.HEAVY_RAIN_LOW_MAX:
        score = _lerp(peak_24, 0.0, config.HEAVY_RAIN_LOW_MAX, 0, 30)
        imd_class = "light/normal rain"
    elif peak_24 <= config.HEAVY_RAIN_MOD_MAX:
        score = _lerp(peak_24, config.HEAVY_RAIN_LOW_MAX, config.HEAVY_RAIN_MOD_MAX, 31, 55)
        imd_class = "IMD moderate rain class"
    elif peak_24 <= config.HEAVY_RAIN_HIGH_MAX:
        x = max(peak_24, config.HEAVY_RAIN_HIGH_MIN)
        score = _lerp(x, config.HEAVY_RAIN_HIGH_MIN, config.HEAVY_RAIN_HIGH_MAX, 56, 80)
        imd_class = "IMD heavy rain class"
    else:
        score = _lerp(peak_24, config.HEAVY_RAIN_HIGH_MAX, config.HEAVY_RAIN_CRIT_CEIL, 81, 100)
        imd_class = "IMD very heavy rain class"

    reason = f"{source_label} {peak_24:.1f} mm in 24h ({imd_class})"
    return clamp_score(score), reason


def score_flood(features: Dict[str, Any], taluka: Dict[str, Any]) -> Tuple[int, str]:
    rain_72 = max(0.0, _num(features.get("rain_72h_mm"), 0.0))
    forecast_72 = max(0.0, _num(features.get("forecast_rain_72h_mm"), 0.0))
    effective = rain_72 + config.FLOOD_FORECAST_WEIGHT * forecast_72

    notes: List[str] = []
    soil = _opt_num(features.get("soil_moisture"))
    if soil is not None and soil > config.FLOOD_SOIL_MOISTURE_THRESHOLD:
        effective *= config.FLOOD_SOIL_MOISTURE_MULTIPLIER
        notes.append(f"wet soil {soil:.2f} (+15%)")

    basin = taluka.get("river_basin") or ""
    upstream_max = max(0.0, _num(features.get("upstream_ghat_rain_72h_mm"), 0.0))
    if basin in config.FLOOD_UPSTREAM_BASINS and upstream_max > 0.0:
        upstream_add = config.FLOOD_UPSTREAM_WEIGHT * upstream_max
        effective += upstream_add
        if upstream_add > config.FLOOD_UPSTREAM_REASON_MIN_MM:
            notes.append(f"upstream {basin} ghat contribution +{upstream_add:.1f} mm")

    if effective < config.FLOOD_LOW_MAX:
        score = _lerp(effective, 0.0, config.FLOOD_LOW_MAX, 0, 30)
    elif effective <= config.FLOOD_MOD_MAX:
        score = _lerp(effective, config.FLOOD_LOW_MAX, config.FLOOD_MOD_MAX, 31, 55)
    elif effective <= config.FLOOD_HIGH_MAX:
        score = _lerp(effective, config.FLOOD_MOD_MAX, config.FLOOD_HIGH_MAX, 56, 80)
    else:
        score = _lerp(effective, config.FLOOD_HIGH_MAX, config.FLOOD_CRIT_CEIL, 81, 100)

    extra = f"; {', '.join(notes)}" if notes else ""
    reason = (
        f"Effective 72h basin rain {effective:.1f} mm "
        f"(observed {rain_72:.1f} mm, forecast {forecast_72:.1f} mm{extra})"
    )
    return clamp_score(score), reason


def score_landslide(features: Dict[str, Any], taluka: Dict[str, Any]) -> Tuple[int, str]:
    rain_72 = max(0.0, _num(features.get("rain_72h_mm"), 0.0))
    forecast_24 = max(0.0, _num(features.get("forecast_rain_24h_mm"), 0.0))
    effective = rain_72 + config.LANDSLIDE_FORECAST_24H_WEIGHT * forecast_24

    is_ghat = bool(taluka.get("is_ghat", False))
    elevation_m = _num(taluka.get("elevation_m"), 0.0)
    is_prone = is_ghat or elevation_m > config.LANDSLIDE_MIN_ELEVATION_M

    if effective < config.LANDSLIDE_LOW_MAX:
        score = _lerp(effective, 0.0, config.LANDSLIDE_LOW_MAX, 0, 30)
    elif effective < config.LANDSLIDE_MOD_MAX:
        score = _lerp(effective, config.LANDSLIDE_LOW_MAX, config.LANDSLIDE_MOD_MAX, 31, 55)
    elif effective <= config.LANDSLIDE_HIGH_MAX:
        score = _lerp(effective, config.LANDSLIDE_MOD_MAX, config.LANDSLIDE_HIGH_MAX, 56, 80)
    else:
        score = _lerp(effective, config.LANDSLIDE_HIGH_MAX, config.LANDSLIDE_CRIT_CEIL, 81, 100)

    if not is_prone:
        score = min(score, config.LANDSLIDE_NON_PRONE_SCORE_CAP)
        reason = (
            f"Terrain not landslide-prone (elevation {int(elevation_m)}m, non-ghat); "
            f"effective rain {effective:.1f} mm (72h {rain_72:.1f} mm, 24h fcst {forecast_24:.1f} mm)"
        )
        return clamp_score(score), reason

    slope_label = "Western Ghats" if is_ghat else f"elevation {int(elevation_m)}m"
    reason = (
        f"Slope-saturation index {effective:.1f} mm in {slope_label} zone "
        f"(72h {rain_72:.1f} mm + 1.5x 24h forecast {forecast_24:.1f} mm)"
    )
    return clamp_score(score), reason


def score_fire(features: Dict[str, Any], taluka: Dict[str, Any]) -> Tuple[int, str]:
    max_temp = _opt_num(features.get("max_temp_next_24h"))
    min_hum = _opt_num(features.get("min_humidity_next_24h"))
    max_gust = _opt_num(features.get("max_gust_next_24h"))
    days_since_rain = features.get("days_since_rain")
    rain_72 = max(0.0, _num(features.get("rain_72h_mm"), 0.0))
    forecast_24 = max(0.0, _num(features.get("forecast_rain_24h_mm"), 0.0))

    # Temperature component
    if max_temp is None:
        temp_pts = 0
    elif max_temp > 40.0:
        temp_pts = 30
    elif max_temp >= 35.0:
        temp_pts = 20
    elif max_temp >= 30.0:
        temp_pts = 10
    else:
        temp_pts = 0

    # Humidity component
    if min_hum is None:
        hum_pts = 0
    elif min_hum < config.FIRE_HUMIDITY_LOW_1:
        hum_pts = config.FIRE_HUMIDITY_POINTS[0]
    elif min_hum <= config.FIRE_HUMIDITY_LOW_2:
        hum_pts = config.FIRE_HUMIDITY_POINTS[1]
    elif min_hum <= config.FIRE_HUMIDITY_LOW_3:
        hum_pts = config.FIRE_HUMIDITY_POINTS[2]
    else:
        hum_pts = config.FIRE_HUMIDITY_POINTS[3]

    # Wind gust component
    if max_gust is None:
        gust_pts = 0
    elif max_gust > config.FIRE_GUST_HIGH:
        gust_pts = config.FIRE_GUST_POINTS[2]
    elif max_gust >= config.FIRE_GUST_LOW:
        gust_pts = config.FIRE_GUST_POINTS[1]
    else:
        gust_pts = config.FIRE_GUST_POINTS[0]

    # Dry days component
    dry_days = config.FIRE_DEFAULT_DRY_DAYS if days_since_rain is None else max(0, int(days_since_rain))
    if dry_days > config.FIRE_DRY_DAYS_3:
        dry_pts = config.FIRE_DRY_DAYS_POINTS[3]
    elif dry_days >= config.FIRE_DRY_DAYS_2:
        dry_pts = config.FIRE_DRY_DAYS_POINTS[2]
    elif dry_days >= config.FIRE_DRY_DAYS_1:
        dry_pts = config.FIRE_DRY_DAYS_POINTS[1]
    else:
        dry_pts = config.FIRE_DRY_DAYS_POINTS[0]

    score = temp_pts + hum_pts + gust_pts + dry_pts

    capped_note = ""
    if rain_72 > config.FIRE_WET_RAIN_72H_CAP_MM or forecast_24 > config.FIRE_WET_FORECAST_24H_CAP_MM:
        score = min(score, config.FIRE_WET_SCORE_CAP)
        capped_note = f"; capped at {config.FIRE_WET_SCORE_CAP} due to recent/forecast rain ({rain_72:.1f} mm 72h)"

    temp_str = f"{max_temp:.1f}°C" if max_temp is not None else "n/a"
    hum_str = f"{min_hum:.0f}%" if min_hum is not None else "n/a"
    gust_str = f"{max_gust:.1f} km/h" if max_gust is not None else "n/a"
    reason = (
        f"Fire index inputs: max temp {temp_str}, min humidity {hum_str}, "
        f"max gust {gust_str}, {dry_days} dry day(s){capped_note}"
    )
    return clamp_score(score), reason


def score_earthquake(features: Dict[str, Any], taluka: Dict[str, Any]) -> Tuple[int, str]:
    zone = str(taluka.get("seismic_zone") or "III")
    base_score = config.EARTHQUAKE_BASE_SCORES.get(zone, config.EARTHQUAKE_BASE_SCORES["III"])
    t_lat = _opt_num(taluka.get("lat"))
    t_lon = _opt_num(taluka.get("lon"))

    quakes: List[Dict[str, Any]] = features.get("recent_earthquakes") or []
    escalating_quake: Optional[Tuple[float, Dict[str, Any]]] = None
    nearby_note_quake: Optional[Tuple[float, Dict[str, Any]]] = None

    if t_lat is not None and t_lon is not None:
        for q in quakes:
            q_lat = _opt_num(q.get("lat"))
            q_lon = _opt_num(q.get("lon"))
            mag = _opt_num(q.get("magnitude"))
            age_h = _opt_num(q.get("age_hours"))
            if q_lat is None or q_lon is None or mag is None:
                continue

            dist = haversine_km(t_lat, t_lon, q_lat, q_lon)

            if (
                mag >= config.EARTHQUAKE_ESCALATE_MAG
                and dist <= config.EARTHQUAKE_ESCALATE_RADIUS_KM
                and (age_h is None or age_h <= config.EARTHQUAKE_ESCALATE_HOURS)
            ):
                if escalating_quake is None or mag > _num(escalating_quake[1].get("magnitude"), 0.0):
                    escalating_quake = (dist, q)

            if (
                mag >= config.EARTHQUAKE_NOTE_MAG
                and dist <= config.EARTHQUAKE_NOTE_RADIUS_KM
                and (age_h is None or age_h <= config.EARTHQUAKE_NOTE_HOURS)
            ):
                if nearby_note_quake is None or mag > _num(nearby_note_quake[1].get("magnitude"), 0.0):
                    nearby_note_quake = (dist, q)

    reason_prefix = f"Seismic zone {zone} (static hazard information)."

    if escalating_quake is not None:
        dist, q = escalating_quake
        escalated_score = config.EARTHQUAKE_ESCALATED_SCORES.get(zone, config.EARTHQUAKE_ESCALATED_SCORES["III"])
        mag = _num(q.get("magnitude"), 0.0)
        place = q.get("place") or "nearby region"
        ev_time = q.get("event_time") or "recent"
        reason = (
            f"{reason_prefix} Escalated due to M{mag:.1f} event {dist:.1f} km away "
            f"({place}, {ev_time})."
        )
        return clamp_score(escalated_score), reason

    if nearby_note_quake is not None:
        dist, q = nearby_note_quake
        mag = _num(q.get("magnitude"), 0.0)
        place = q.get("place") or "nearby region"
        reason = (
            f"{reason_prefix} Minor nearby activity noted: M{mag:.1f} at {dist:.1f} km ({place})."
        )
        return clamp_score(base_score), reason

    if features.get("usgs_unavailable"):
        return clamp_score(base_score), f"{reason_prefix} Live USGS feed unavailable; using static zone baseline ({base_score})."

    return clamp_score(base_score), f"{reason_prefix} No M>=3.0 tremor within 50 km (72h) or M>=4.0 within 100 km (7d)."


def score_cyclone(features: Dict[str, Any], taluka: Dict[str, Any]) -> Tuple[int, str]:
    max_gust = max(0.0, _num(features.get("max_gust_next_24h"), 0.0))
    pressure_drop = max(0.0, _num(features.get("pressure_drop_24h"), 0.0))
    forecast_24 = max(0.0, _num(features.get("forecast_rain_24h_mm"), 0.0))

    if max_gust < config.CYCLONE_GUST_LOW_MAX:
        score = _lerp(max_gust, 0.0, config.CYCLONE_GUST_LOW_MAX, 0, 30)
    elif max_gust <= config.CYCLONE_GUST_MOD_MAX:
        score = _lerp(max_gust, config.CYCLONE_GUST_LOW_MAX, config.CYCLONE_GUST_MOD_MAX, 31, 55)
    elif max_gust <= config.CYCLONE_GUST_HIGH_MAX:
        score = _lerp(max_gust, config.CYCLONE_GUST_MOD_MAX, config.CYCLONE_GUST_HIGH_MAX, 56, 80)
    else:
        score = _lerp(max_gust, config.CYCLONE_GUST_HIGH_MAX, config.CYCLONE_GUST_CRIT_CEIL, 81, 100)

    has_pressure_drop = pressure_drop >= config.CYCLONE_MIN_PRESSURE_DROP_HPA
    has_heavy_rain = forecast_24 > config.CYCLONE_MIN_FORECAST_RAIN_24H_MM

    gate_note = ""
    if score > config.CYCLONE_GATED_SCORE_CAP and not (has_pressure_drop and has_heavy_rain):
        score = config.CYCLONE_GATED_SCORE_CAP
        gate_note = " Capped at moderate (55) without both >=6 hPa pressure drop and >50 mm forecast rain."

    reason = (
        f"Indirect cyclonic influence (strong wind/rain), not a direct cyclone landfall risk. "
        f"Max gust {max_gust:.1f} km/h, 24h pressure drop {pressure_drop:.1f} hPa, "
        f"24h forecast rain {forecast_24:.1f} mm.{gate_note}"
    )
    return clamp_score(score), reason


SCORERS = {
    "heavy_rain": score_heavy_rain,
    "flood": score_flood,
    "landslide": score_landslide,
    "fire": score_fire,
    "earthquake": score_earthquake,
    "cyclone": score_cyclone,
}
