"""
DisasterOps Historical Backtest CLI
Reads weather_daily_history from Supabase and data/known_events.csv,
reuses pure scorers from api/prediction/scorers.py, and writes:
  - backtest_report.md
  - backtest_report.csv

Limitations (stated in report):
  1. Uses daily historical weather only (perfect-forecast assumption for 24h/72h forward sums).
  2. Soil moisture is unavailable in Open-Meteo daily archive, so the flood soil moisture modifier is skipped.
  3. Upstream ghat rain_72h_mm uses rolling 3-day daily rainfall sums per basin.
"""

import os
import sys
import csv
import argparse
from collections import defaultdict
from datetime import date, datetime, timedelta
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

from dotenv import load_dotenv
from supabase import create_client

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))

from api.prediction import config
from api.prediction.levels import score_to_level
from api.prediction.scorers import SCORERS


def load_env():
    api_env = ROOT / "api" / ".env"
    if api_env.exists():
        load_dotenv(dotenv_path=api_env)
    load_dotenv()


def parse_date_range(date_expr: str) -> Tuple[date, date]:
    raw = date_expr.strip()
    if ".." in raw:
        left, right = raw.split("..", 1)
        return date.fromisoformat(left.strip()), date.fromisoformat(right.strip())
    d = date.fromisoformat(raw)
    return d, d


def load_known_events(csv_path: Path) -> List[Dict[str, Any]]:
    events: List[Dict[str, Any]] = []
    with csv_path.open("r", encoding="utf-8") as f:
        lines = [line for line in f if line.strip() and not line.lstrip().startswith("#")]
    reader = csv.DictReader(lines)
    for row in reader:
        start_d, end_d = parse_date_range(row["date"])
        districts = [d.strip() for d in (row.get("district") or "").split(";") if d.strip()]
        talukas = [t.strip() for t in (row.get("taluka") or "").split(";") if t.strip()]
        events.append(
            {
                "date_label": row["date"].strip(),
                "start_date": start_d,
                "end_date": end_d,
                "districts": districts,
                "talukas": talukas,
                "type": row["type"].strip(),
                "source_note": (row.get("source_note") or "").strip(),
            }
        )
    return events


def fetch_simulated_taluka_dates(supabase) -> set[Tuple[str, date]]:
    """Fetch (taluka_id, date) pairs that have simulated weather_snapshots so backtest excludes them."""
    excluded: set[Tuple[str, date]] = set()
    try:
        res = (
            supabase.table("weather_snapshots")
            .select("taluka_id, forecast_for, raw")
            .contains("raw", {"simulated": True})
            .execute()
        )
        for r in res.data or []:
            fc = r.get("forecast_for")
            tid = r.get("taluka_id")
            if fc and tid:
                dt = datetime.fromisoformat(str(fc).replace("Z", "+00:00"))
                excluded.add((tid, dt.date()))
    except Exception:
        pass
    return excluded


def fetch_all_daily_history(supabase) -> Dict[str, Dict[date, Dict[str, Any]]]:
    """
    Paginate through weather_daily_history (1000 rows per page) into
    daily_map[taluka_id][date] = row, excluding simulated rows.
    """
    simulated_pairs = fetch_simulated_taluka_dates(supabase)
    daily_map: Dict[str, Dict[date, Dict[str, Any]]] = defaultdict(dict)
    page_size = 1000
    offset = 0
    while True:
        res = (
            supabase.table("weather_daily_history")
            .select("taluka_id, date, rain_sum_mm, temp_max_c, temp_min_c, wind_max_kmh, humidity_mean")
            .order("date", desc=False)
            .range(offset, offset + page_size - 1)
            .execute()
        )
        rows = res.data or []
        for r in rows:
            d = date.fromisoformat(r["date"])
            if (r["taluka_id"], d) in simulated_pairs:
                continue
            daily_map[r["taluka_id"]][d] = r
        if len(rows) < page_size:
            break
        offset += page_size
    return daily_map


def build_daily_features(
    taluka: Dict[str, Any],
    target_date: date,
    daily_by_taluka: Dict[str, Dict[date, Dict[str, Any]]],
    upstream_basin_72h: Dict[str, float],
) -> Optional[Dict[str, Any]]:
    t_hist = daily_by_taluka.get(taluka["id"])
    if not t_hist or target_date not in t_hist:
        return None

    def rain_on(d: date) -> float:
        row = t_hist.get(d)
        if not row or row.get("rain_sum_mm") is None:
            return 0.0
        return float(row["rain_sum_mm"])

    rain_24 = rain_on(target_date)
    rain_72 = sum(rain_on(target_date - timedelta(days=k)) for k in range(0, 3))
    forecast_rain_24 = rain_on(target_date + timedelta(days=1))
    forecast_rain_72 = sum(rain_on(target_date + timedelta(days=k)) for k in range(1, 4))

    day_row = t_hist[target_date]
    next_row = t_hist.get(target_date + timedelta(days=1)) or day_row

    # Days since rain > 2mm looking back up to 30 days
    days_since_rain = 30
    for k in range(0, 31):
        if rain_on(target_date - timedelta(days=k)) > config.FIRE_RAIN_DAY_THRESHOLD_MM:
            days_since_rain = k
            break

    return {
        "rain_24h_mm": rain_24,
        "rain_72h_mm": rain_72,
        "forecast_rain_24h_mm": forecast_rain_24,
        "forecast_rain_72h_mm": forecast_rain_72,
        "max_temp_next_24h": next_row.get("temp_max_c"),
        "min_humidity_next_24h": next_row.get("humidity_mean"),
        "max_gust_next_24h": next_row.get("wind_max_kmh"),
        "soil_moisture": None,  # Unavailable in daily archive
        "pressure_drop_24h": 0.0,
        "upstream_ghat_rain_72h_mm": upstream_basin_72h.get(taluka["river_basin"], 0.0),
        "days_since_rain": days_since_rain,
        "days_since_rain_fallback": False,
        "usgs_unavailable": True,
        "recent_earthquakes": [],
    }


def compute_upstream_basin_72h(
    talukas: List[Dict[str, Any]],
    target_date: date,
    daily_by_taluka: Dict[str, Dict[date, Dict[str, Any]]],
) -> Dict[str, float]:
    basin_max: Dict[str, float] = {}
    for t in talukas:
        if not t["is_ghat"] or t["river_basin"] not in config.FLOOD_UPSTREAM_BASINS:
            continue
        t_hist = daily_by_taluka.get(t["id"]) or {}
        r72 = sum(
            float((t_hist.get(target_date - timedelta(days=k)) or {}).get("rain_sum_mm") or 0.0)
            for k in range(0, 3)
        )
        if r72 > basin_max.get(t["river_basin"], 0.0):
            basin_max[t["river_basin"]] = r72
    return basin_max


def main():
    load_env()
    parser = argparse.ArgumentParser(description="Backtest DisasterOps pure rule scorers against weather_daily_history")
    parser.add_argument("--csv", default=str(ROOT / "data" / "known_events.csv"))
    parser.add_argument("--out-md", default=str(ROOT / "backtest_report.md"))
    parser.add_argument("--out-csv", default=str(ROOT / "backtest_report.csv"))
    args = parser.parse_args()

    url = os.getenv("SUPABASE_URL")
    key = os.getenv("SUPABASE_SERVICE_KEY") or os.getenv("SUPABASE_SERVICE_ROLE_KEY")
    if not url or not key:
        print("Error: SUPABASE_URL and SUPABASE_SERVICE_KEY must be set in api/.env", file=sys.stderr)
        sys.exit(1)

    sb = create_client(url, key)
    districts_res = sb.table("districts").select("id, name").execute()
    dist_by_id = {d["id"]: d["name"] for d in (districts_res.data or [])}

    talukas_res = sb.table("talukas").select("*").execute()
    talukas: List[Dict[str, Any]] = []
    for t in talukas_res.data or []:
        t["district_name"] = dist_by_id.get(t["district_id"], "")
        talukas.append(t)

    events = load_known_events(Path(args.csv))
    daily_by_taluka = fetch_all_daily_history(sb)

    # Precompute upstream basin 72h for every date present in daily history
    all_dates = sorted({d for t_map in daily_by_taluka.values() for d in t_map.keys()})
    upstream_cache: Dict[date, Dict[str, float]] = {}
    for d in all_dates:
        upstream_cache[d] = compute_upstream_basin_72h(talukas, d, daily_by_taluka)

    # 1. Event evaluation (date - 1 day to end_date + 1 day)
    event_results: List[Dict[str, Any]] = []
    hits = 0
    evaluated_events = 0

    for ev in events:
        scorer = SCORERS.get(ev["type"])
        if not scorer:
            continue

        if ev["talukas"]:
            target_talukas = [
                t for t in talukas
                if t["name"] in ev["talukas"] and (not ev["districts"] or t["district_name"] in ev["districts"])
            ]
        else:
            target_talukas = [t for t in talukas if t["district_name"] in ev["districts"]]

        win_start = ev["start_date"] - timedelta(days=1)
        win_end = ev["end_date"] + timedelta(days=1)

        max_score = -1
        max_level = "no_data"
        max_taluka = "—"
        cur = win_start
        while cur <= win_end:
            up_map = upstream_cache.get(cur) or compute_upstream_basin_72h(talukas, cur, daily_by_taluka)
            for t in target_talukas:
                feats = build_daily_features(t, cur, daily_by_taluka, up_map)
                if feats is None:
                    continue
                sc, _ = scorer(feats, t)
                if sc > max_score:
                    max_score = sc
                    max_level = score_to_level(sc)
                    max_taluka = t["name"]
            cur += timedelta(days=1)

        if max_score < 0:
            outcome = "NO_DATA"
            score_display = "N/A"
        else:
            evaluated_events += 1
            is_hit = max_level in ("high", "critical")
            if is_hit:
                hits += 1
            outcome = "HIT" if is_hit else "MISS"
            score_display = str(max_score)

        event_results.append(
            {
                "date": ev["date_label"],
                "district": ";".join(ev["districts"]),
                "taluka": ";".join(ev["talukas"]) if ev["talukas"] else "(All in district)",
                "type": ev["type"],
                "outcome": outcome,
                "max_score": score_display,
                "max_level": max_level,
                "peak_taluka": max_taluka,
                "source_note": ev["source_note"],
            }
        )

    # 2. Monsoon Flag Rate (June-September 2015-2024)
    flag_categories = ("flood", "heavy_rain", "landslide")
    total_monsoon_taluka_days = 0
    flagged_counts = {c: 0 for c in flag_categories}

    monsoon_dates = [
        d for d in all_dates
        if 2015 <= d.year <= 2024 and d.month in (6, 7, 8, 9)
    ]

    for d in monsoon_dates:
        up_map = upstream_cache.get(d, {})
        for t in talukas:
            feats = build_daily_features(t, d, daily_by_taluka, up_map)
            if feats is None:
                continue
            total_monsoon_taluka_days += 1
            for cat in flag_categories:
                sc, _ = SCORERS[cat](feats, t)
                if score_to_level(sc) in ("high", "critical"):
                    flagged_counts[cat] += 1

    flag_rates = {
        cat: (
            round(100.0 * flagged_counts[cat] / total_monsoon_taluka_days, 2)
            if total_monsoon_taluka_days > 0
            else 0.0
        )
        for cat in flag_categories
    }

    # 3. Write CSV & Markdown reports
    out_csv_path = Path(args.out_csv)
    with out_csv_path.open("w", encoding="utf-8", newline="") as f:
        writer = csv.DictWriter(
            f,
            fieldnames=[
                "date",
                "district",
                "taluka",
                "type",
                "outcome",
                "max_score",
                "max_level",
                "peak_taluka",
                "source_note",
            ],
        )
        writer.writeheader()
        writer.writerows(event_results)

    summary_line = (
        f"Summary: {hits} / {evaluated_events} evaluated events HIT "
        f"(total listed: {len(event_results)}) | "
        f"Monsoon Flag Rates (Jun-Sep 2015-2024, n={total_monsoon_taluka_days} taluka-days): "
        f"flood={flag_rates['flood']}%, heavy_rain={flag_rates['heavy_rain']}%, landslide={flag_rates['landslide']}%"
    )

    md_lines = [
        "# DisasterOps Historical Backtest Report",
        "",
        "## Limitations",
        "- Built from daily `weather_daily_history` only (`rain_24h = day`, `rain_72h = rolling 3 days`).",
        "- Forecast terms use actual subsequent 1-day / 3-day rainfall (**perfect-forecast assumption**).",
        "- Soil moisture is unavailable in the daily archive, so the flood soil-moisture multiplier is skipped.",
        "",
        "## Event Hit / Miss Results",
        "",
        "| Date | District(s) | Taluka(s) | Type | Outcome | Max Score | Max Level | Peak Taluka |",
        "|---|---|---|---|---|---:|---|---|",
    ]
    for r in event_results:
        md_lines.append(
            f"| {r['date']} | {r['district']} | {r['taluka']} | {r['type']} | {r['outcome']} | {r['max_score']} | {r['max_level']} | {r['peak_taluka']} |"
        )

    md_lines.extend(
        [
            "",
            "## Monsoon Flag Rate (June–September 2015–2024)",
            "",
            f"- Evaluated taluka-days: **{total_monsoon_taluka_days}**",
            f"- **flood**: {flag_rates['flood']}% ({flagged_counts['flood']} high/critical)",
            f"- **heavy_rain**: {flag_rates['heavy_rain']}% ({flagged_counts['heavy_rain']} high/critical)",
            f"- **landslide**: {flag_rates['landslide']}% ({flagged_counts['landslide']} high/critical)",
            "",
            f"**{summary_line}**",
            "",
        ]
    )

    out_md_path = Path(args.out_md)
    out_md_path.write_text("\n".join(md_lines), encoding="utf-8")

    print("\n".join(md_lines))


if __name__ == "__main__":
    main()
