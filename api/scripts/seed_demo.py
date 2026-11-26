"""
Seed & Verify Demo Accounts + Module Readiness for DisasterOps
Ensures all 4 RBAC demo accounts exist in Supabase Auth + profiles,
ensures the 'incident-photos' storage bucket exists, and prints verification status.
"""

import os
import sys
from pathlib import Path

from dotenv import load_dotenv
from supabase import create_client

ROOT = Path(__file__).resolve().parents[2]
load_dotenv(dotenv_path=ROOT / "api" / ".env")
load_dotenv()

DEMO_USERS = [
    ("citizen@demo.com", "Demo@1234", "Amit Sharma", "+919000000001", "citizen"),
    ("volunteer@demo.com", "Demo@1234", "Priya Rescue", "+919000000002", "volunteer"),
    ("authority@demo.com", "Demo@1234", "Rahul Authority", "+919000000003", "authority"),
    ("admin@demo.com", "Demo@1234", "Admin User", "+919000000004", "admin"),
]


def main():
    url = os.getenv("SUPABASE_URL")
    key = os.getenv("SUPABASE_SERVICE_KEY") or os.getenv("SUPABASE_SERVICE_ROLE_KEY")
    if not url or not key:
        print("Error: SUPABASE_URL and SUPABASE_SERVICE_KEY must be set in api/.env", file=sys.stderr)
        sys.exit(1)

    sb = create_client(url, key)

    existing_users = {u.email: u for u in sb.auth.admin.list_users()}
    user_ids = {}

    for email, pwd, name, phone, role in DEMO_USERS:
        if email not in existing_users:
            created = sb.auth.admin.create_user(
                {
                    "email": email,
                    "password": pwd,
                    "email_confirm": True,
                    "user_metadata": {"full_name": name, "phone": phone},
                }
            )
            uid = str(created.user.id)
            print(f"[CREATED] {email} ({uid})")
        else:
            uid = str(existing_users[email].id)
            # Ensure password & email confirmation match demo credentials
            sb.auth.admin.update_user_by_id(
                uid,
                {
                    "password": pwd,
                    "email_confirm": True,
                    "user_metadata": {"full_name": name, "phone": phone},
                },
            )
            print(f"[SYNCED]  {email} ({uid})")

        user_ids[role] = uid
        sb.table("profiles").upsert(
            {
                "id": uid,
                "full_name": name,
                "phone": phone,
                "role": role,
            }
        ).execute()

    # Ensure incident-photos bucket exists
    buckets = {b.name for b in sb.storage.list_buckets()}
    if "incident-photos" not in buckets:
        sb.storage.create_bucket(
            "incident-photos",
            options={
                "public": True,
                "file_size_limit": 5242880,
                "allowed_mime_types": ["image/jpeg", "image/png", "image/webp", "image/gif"],
            },
        )
        print("[CREATED] Storage bucket 'incident-photos' (public, 5 MB limit)")
    else:
        print("[OK]      Storage bucket 'incident-photos' already exists")

    # Ensure at least one volunteer-reported incident exists alongside citizen's so isolation can be tested
    inc_res = sb.table("incidents").select("id, reporter_id, title, status").execute()
    existing_incidents = inc_res.data or []
    reporter_set = {row["reporter_id"] for row in existing_incidents}

    taluka_lookup = {
        t["name"]: t["id"]
        for t in (sb.table("talukas").select("id, name").in_("name", ["Mulshi", "Mahabaleshwar"]).execute().data or [])
    }

    if user_ids.get("citizen") not in reporter_set and "Mulshi" in taluka_lookup:
        ins = sb.table("incidents").insert(
            {
                "reporter_id": user_ids["citizen"],
                "taluka_id": taluka_lookup["Mulshi"],
                "type": "heavy_rain",
                "severity": "moderate",
                "title": "Waterlogging near Mulshi Dam approach road",
                "description": "Heavy overnight rain caused runoff across the main approach road near Mulshi.",
                "lat": 18.5011,
                "lon": 73.5131,
                "status": "reported",
            }
        ).execute()
        if ins.data:
            print(f"[SEEDED]  Citizen incident: {ins.data[0]['id']}")

    if user_ids.get("volunteer") not in reporter_set and "Mahabaleshwar" in taluka_lookup:
        ins = sb.table("incidents").insert(
            {
                "reporter_id": user_ids["volunteer"],
                "taluka_id": taluka_lookup["Mahabaleshwar"],
                "type": "landslide",
                "severity": "high",
                "title": "Minor slope slip on Mahabaleshwar ghat bend",
                "description": "Debris blocking one lane along the ghat road; field volunteers monitoring traffic.",
                "lat": 17.9237,
                "lon": 73.6586,
                "status": "verified",
            }
        ).execute()
        if ins.data:
            print(f"[SEEDED]  Volunteer incident: {ins.data[0]['id']}")

    # Print full verification summary
    print("\n=== DEMO CREDENTIALS ===")
    for email, pwd, name, phone, role in DEMO_USERS:
        print(f"Role: {role:<10} | Email: {email:<20} | Password: {pwd} | ID: {user_ids[role]} | Phone: {phone} | Name: {name}")

    print("\n=== LIVE MODULE STATUS ===")
    for tbl in ["districts", "talukas", "incidents", "incident_updates", "weather_snapshots", "ingestion_runs", "predictions", "audit_logs"]:
        r = sb.table(tbl).select("id", count="exact").limit(1).execute()
        print(f"  {tbl:<20}: {r.count} rows")

    twl = sb.table("taluka_weather_latest").select("taluka_id, rain_24h_mm, rain_72h_mm", count="exact").execute()
    non_null_24 = sum(1 for r in (twl.data or []) if r.get("rain_24h_mm") is not None)
    non_null_72 = sum(1 for r in (twl.data or []) if r.get("rain_72h_mm") is not None)
    print(f"  taluka_weather_latest: {twl.count} rows (non-null rain_24h={non_null_24}, rain_72h={non_null_72})")


if __name__ == "__main__":
    main()
