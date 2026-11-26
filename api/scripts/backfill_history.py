"""
Historical Daily Weather Backfill CLI for DisasterOps (Pune Division)
Uses Open-Meteo Archive API for daily variables and upserts into weather_daily_history.

Usage:
  python api/scripts/backfill_history.py --start 2015-01-01 --end 2026-11-24
  python api/scripts/backfill_history.py --start 2023-01-01 --end 2023-12-31 --taluka Mulshi
"""

import os
import sys
import time
import math
import argparse
from datetime import date, datetime, timedelta
from pathlib import Path
from typing import Any, Dict, List, Optional
from zoneinfo import ZoneInfo

import httpx
from dotenv import load_dotenv
from supabase import create_client

ARCHIVE_URL = "https://archive-api.open-meteo.com/v1/archive"
DAILY_VARS = (
    "precipitation_sum,temperature_2m_max,temperature_2m_min,"
    "wind_speed_10m_max,relative_humidity_2m_mean"
)
IST = ZoneInfo("Asia/Kolkata")


def load_env():
    api_env = Path(__file__).resolve().parents[1] / ".env"
    if api_env.exists():
        load_dotenv(dotenv_path=api_env)
    load_dotenv()


def safe_float(val: Any) -> Optional[float]:
    if val is None:
        return None
    try:
        num = float(val)
        return None if (math.isnan(num) or math.isinf(num)) else num
    except (TypeError, ValueError):
        return None


def yearly_ranges(start_d: date, end_d: date):
    year = start_d.year
    while year <= end_d.year:
        chunk_start = max(start_d, date(year, 1, 1))
        chunk_end = min(end_d, date(year, 12, 31))
        if chunk_start <= chunk_end:
            yield chunk_start, chunk_end
        year += 1


def fetch_existing_dates(supabase, taluka_id: str, start_d: date, end_d: date) -> set:
    existing = set()
    res = (
        supabase.table("weather_daily_history")
        .select("date")
        .eq("taluka_id", taluka_id)
        .gte("date", start_d.isoformat())
        .lte("date", end_d.isoformat())
        .execute()
    )
    for row in res.data or []:
        existing.add(row["date"])
    return existing


def backfill_taluka_chunk(
    supabase,
    client: httpx.Client,
    taluka: Dict[str, Any],
    chunk_start: date,
    chunk_end: date,
    delay_sec: float,
) -> int:
    expected_days = (chunk_end - chunk_start).days + 1
    existing_dates = fetch_existing_dates(supabase, taluka["id"], chunk_start, chunk_end)

    if len(existing_dates) >= expected_days:
        print(
            f"  [SKIP] {taluka['name']} {chunk_start}..{chunk_end} already complete ({len(existing_dates)}/{expected_days} days)"
        )
        return 0

    params = {
        "latitude": taluka["lat"],
        "longitude": taluka["lon"],
        "start_date": chunk_start.isoformat(),
        "end_date": chunk_end.isoformat(),
        "daily": DAILY_VARS,
        "timezone": "Asia/Kolkata",
        "wind_speed_unit": "kmh",
    }

    resp = None
    for attempt in range(1, 4):
        try:
            resp = client.get(ARCHIVE_URL, params=params)
            if resp.status_code == 429:
                wait_s = delay_sec * (2 ** attempt)
                print(f"  [RATE LIMIT] {taluka['name']} {chunk_start.year}: sleeping {wait_s:.1f}s")
                time.sleep(wait_s)
                continue
            resp.raise_for_status()
            break
        except Exception as exc:
            if attempt == 3:
                raise RuntimeError(f"Archive request failed for {taluka['name']}: {exc}") from exc
            time.sleep(delay_sec * attempt)

    payload = resp.json() if resp else {}
    daily = payload.get("daily") or {}
    dates = daily.get("time") or []
    rain_sums = daily.get("precipitation_sum") or []
    t_maxs = daily.get("temperature_2m_max") or []
    t_mins = daily.get("temperature_2m_min") or []
    wind_maxs = daily.get("wind_speed_10m_max") or []
    hums = daily.get("relative_humidity_2m_mean") or []

    rows_to_upsert: List[Dict[str, Any]] = []
    for idx, d_str in enumerate(dates):
        if d_str in existing_dates:
            continue

        def at(arr: list, i: int):
            return arr[i] if i < len(arr) else None

        rows_to_upsert.append(
            {
                "taluka_id": taluka["id"],
                "date": d_str,
                "rain_sum_mm": safe_float(at(rain_sums, idx)),
                "temp_max_c": safe_float(at(t_maxs, idx)),
                "temp_min_c": safe_float(at(t_mins, idx)),
                "wind_max_kmh": safe_float(at(wind_maxs, idx)),
                "humidity_mean": safe_float(at(hums, idx)),
            }
        )

    if rows_to_upsert:
        supabase.table("weather_daily_history").upsert(
            rows_to_upsert, on_conflict="taluka_id,date"
        ).execute()

    print(
        f"  [OK] {taluka['name']} {chunk_start}..{chunk_end}: inserted/updated {len(rows_to_upsert)} days (skipped {len(existing_dates)})"
    )
    time.sleep(delay_sec)
    return len(rows_to_upsert)


def main():
    load_env()
    yesterday_ist = (datetime.now(IST) - timedelta(days=1)).date()

    parser = argparse.ArgumentParser(description="Backfill historical daily weather from Open-Meteo Archive")
    parser.add_argument("--start", default="2015-01-01", help="Start date YYYY-MM-DD (default: 2015-01-01)")
    parser.add_argument(
        "--end",
        default=yesterday_ist.isoformat(),
        help=f"End date YYYY-MM-DD (default: {yesterday_ist.isoformat()})",
    )
    parser.add_argument("--taluka", default=None, help="Optional single taluka name to backfill")
    parser.add_argument("--delay", type=float, default=0.5, help="Delay seconds between API calls (default: 0.5)")
    args = parser.parse_args()

    start_d = date.fromisoformat(args.start)
    end_d = date.fromisoformat(args.end)
    if start_d > end_d:
        print("Error: --start must be <= --end", file=sys.stderr)
        sys.exit(1)

    supabase_url = os.getenv("SUPABASE_URL")
    service_key = os.getenv("SUPABASE_SERVICE_KEY") or os.getenv("SUPABASE_SERVICE_ROLE_KEY")
    if not supabase_url or not service_key:
        print("Error: SUPABASE_URL and SUPABASE_SERVICE_KEY must be set in api/.env", file=sys.stderr)
        sys.exit(1)

    supabase = create_client(supabase_url, service_key)

    query = supabase.table("talukas").select("id, name, lat, lon").order("name")
    if args.taluka:
        query = query.ilike("name", args.taluka)
    talukas = (query.execute()).data or []

    if not talukas:
        print("No matching talukas found.", file=sys.stderr)
        sys.exit(1)

    print(f"Starting backfill for {len(talukas)} taluka(s) from {start_d} to {end_d}...")
    total_rows = 0

    with httpx.Client(timeout=30.0) as client:
        for idx, taluka in enumerate(talukas, start=1):
            print(f"[{idx}/{len(talukas)}] {taluka['name']} ({taluka['lat']}, {taluka['lon']})")
            for chunk_start, chunk_end in yearly_ranges(start_d, end_d):
                total_rows += backfill_taluka_chunk(
                    supabase, client, taluka, chunk_start, chunk_end, args.delay
                )

    print(f"Backfill complete. Total new daily rows upserted: {total_rows}")


if __name__ == "__main__":
    main()
