"""
DisasterOps Public Citizen Portal Acceptance Tests.
Covers security boundaries, read-only SQL view definitions, Guest SOS rate limits/circuit breaker,
PII/language/privacy invariants, and optional live Supabase anon-key verification.
"""

import os
import re
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest.mock import patch

import pytest
from fastapi.testclient import TestClient

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

os.environ.setdefault("MFA_SECRET", "test-secret-for-public-portal-32chars")

import api.main as main_mod
from tests.test_alerts_sms import InMemorySupabase


class PublicPortalMemorySupabase(InMemorySupabase):
    def __init__(self):
        super().__init__()
        self.tables["incidents"] = []
        self.tables["sos_rate_events"] = []


def test_migration_009_public_views_and_least_privilege():
    sql_path = ROOT / "supabase" / "migrations" / "009_public_views.sql"
    sql = sql_path.read_text(encoding="utf-8")

    # All 6 public views must be created
    for view_name in (
        "public_risk_latest",
        "public_alerts_active",
        "public_shelters",
        "public_incidents_verified",
        "public_weather_latest",
        "public_status",
    ):
        assert f"CREATE OR REPLACE VIEW public.{view_name}" in sql
        assert f"GRANT SELECT ON public.{view_name} TO anon, authenticated;" in sql

    # Sensitive tables must NEVER be granted to anon
    assert "GRANT SELECT ON public.profiles" not in sql
    assert "GRANT SELECT ON public.incidents" not in sql
    assert "GRANT SELECT ON public.notifications" not in sql
    assert "GRANT SELECT ON public.otp_codes" not in sql
    assert "GRANT SELECT ON public.audit_logs" not in sql
    assert "GRANT SELECT ON public.sos_rate_events" not in sql
    assert "REVOKE ALL ON public.sos_rate_events FROM anon, authenticated;" in sql

    # Phone privacy on public_shelters
    assert "ADD COLUMN IF NOT EXISTS show_public_contact BOOLEAN NOT NULL DEFAULT false" in sql
    assert "WHEN s.show_public_contact THEN s.contact_phone" in sql

    # Coarse coordinates and strict status/guest filtering on public_incidents_verified
    assert "ROUND(i.lat::numeric, 2)::double precision AS lat" in sql
    assert "ROUND(i.lon::numeric, 2)::double precision AS lon" in sql
    assert "i.status IN ('verified', 'in_progress')" in sql
    assert "i.is_guest = false" in sql
    for forbidden_col in ("i.title", "i.description", "i.photo_url", "i.reporter_id", "i.guest_contact_phone"):
        assert forbidden_col not in sql.split("CREATE OR REPLACE VIEW public.public_incidents_verified")[1].split("CREATE OR REPLACE VIEW")[0]

    # Guest SOS RLS isolation: reporter_id OR authority/admin only
    assert "reporter_id = auth.uid()" in sql
    assert "public.get_my_role() IN ('authority', 'admin')" in sql


def test_web_has_no_service_key_and_cookie_free_language():
    web_src_dirs = [ROOT / "web" / "app", ROOT / "web" / "lib", ROOT / "web" / "components"]
    for directory in web_src_dirs:
        for file_path in directory.rglob("*"):
            if file_path.suffix not in (".ts", ".tsx"):
                continue
            text = file_path.read_text(encoding="utf-8")
            assert "SUPABASE_SERVICE_KEY" not in text, f"Forbidden service key in {file_path}"
            assert "SUPABASE_SERVICE_ROLE_KEY" not in text, f"Forbidden service role key in {file_path}"

    # Language on /public must stay cookie-free & localStorage-free
    public_dirs = [ROOT / "web" / "app" / "public", ROOT / "web" / "components" / "public"]
    for directory in public_dirs:
        for file_path in directory.rglob("*"):
            if file_path.suffix not in (".ts", ".tsx"):
                continue
            text = file_path.read_text(encoding="utf-8")
            assert "document.cookie" not in text
            assert "localStorage" not in text


def test_middleware_and_auth_links_regression():
    mw = (ROOT / "web" / "middleware.ts").read_text(encoding="utf-8")
    assert 'pathname.startsWith("/public")' in mw
    assert 'pathname.startsWith("/api/public")' in mw
    assert '"/dashboard"' in mw
    assert '"/admin"' in mw
    assert '"/login"' in mw

    home = (ROOT / "web" / "app" / "page.tsx").read_text(encoding="utf-8")
    assert 'redirect("/public")' in home
    assert 'redirect("/dashboard")' in home

    login = (ROOT / "web" / "app" / "login" / "page.tsx").read_text(encoding="utf-8")
    assert 'href="/public"' in login
    assert "Public portal" in login


def test_public_forecast_horizon_stays_24_to_72h():
    i18n = (ROOT / "web" / "lib" / "i18n-alerts.ts").read_text(encoding="utf-8")
    assert "Next 24-72 hours" in i18n
    assert not re.search(r"(5-day|7-day|10-day|14-day|168h)", i18n, re.IGNORECASE)


def test_fastapi_guest_sos_auth_rate_limits_and_circuit_breaker():
    db = PublicPortalMemorySupabase()
    taluka_id = "11111111-1111-1111-1111-111111111111"
    db.tables["talukas"].append(
        {"id": taluka_id, "name": "Mulshi", "name_mr": "मुळशी", "lat": 18.5, "lon": 73.5}
    )
    # Seed stale (>7 days) rate event to verify automatic cleanup
    stale_ts = (datetime.now(timezone.utc) - timedelta(days=9)).isoformat()
    db.tables["sos_rate_events"].append(
        {"id": "stale-1", "ip_hash": "old-hash-0000000000", "created_at": stale_ts}
    )

    import jwt
    client = TestClient(main_mod.app)
    token = jwt.encode(
        {"sub": "web-public-sos", "type": "internal_service", "exp": datetime.now(timezone.utc) + timedelta(minutes=5)},
        main_mod.JWT_SECRET,
        algorithm="HS256",
    )
    ip_hash = "a" * 64

    with patch.object(main_mod, "supabase", db):
        # 1. Unauthorized without valid X-Internal-Token
        bad_auth = client.post(
            "/internal/public/sos",
            json={
                "ip_hash": ip_hash,
                "guest_category": "flood",
                "description": "Water rising near school road",
                "taluka_id": taluka_id,
            },
        )
        assert bad_auth.status_code in (401, 403)

        # 2. Valid submissions up to 3/hour succeed and create unverified guest incidents
        for idx in range(3):
            ok = client.post(
                "/internal/public/sos",
                headers={"X-Internal-Token": token},
                json={
                    "ip_hash": ip_hash,
                    "guest_category": "medical" if idx == 0 else "flood",
                    "description": f"Need urgent help at checkpoint {idx}",
                    "taluka_id": taluka_id,
                    "lat": 18.51,
                    "lon": 73.52,
                    "guest_contact_phone": "+919876543210",
                },
            )
            assert ok.status_code == 200
            assert ok.json()["received"] is True

        # Stale >7d rate event should have been cleaned up
        assert all(r["id"] != "stale-1" for r in db.tables["sos_rate_events"])
        assert len(db.tables["incidents"]) == 3
        first_inc = db.tables["incidents"][0]
        assert first_inc["reporter_id"] is None
        assert first_inc["is_guest"] is True
        assert first_inc["status"] == "reported"
        assert first_inc["guest_category"] == "medical"
        assert first_inc["type"] == "other"
        assert first_inc["guest_contact_phone"] == "+919876543210"
        # Guest SOS must NEVER trigger public alerts or notifications
        assert len(db.tables["alerts"]) == 0
        assert len(db.tables["alert_events"]) == 0
        assert len(db.tables["notifications"]) == 0

        # 3. 4th request within 1 hour from same ip_hash -> 429
        too_many_hr = client.post(
            "/internal/public/sos",
            headers={"X-Internal-Token": token},
            json={
                "ip_hash": ip_hash,
                "guest_category": "flood",
                "description": "Fourth request in one hour",
                "taluka_id": taluka_id,
            },
        )
        assert too_many_hr.status_code == 429

        # 4. Daily limit (10/day) even when hourly window passed
        daily_hash = "b" * 64
        two_hours_ago = (datetime.now(timezone.utc) - timedelta(hours=2)).isoformat()
        for i in range(10):
            db.tables["sos_rate_events"].append(
                {"id": f"day-{i}", "ip_hash": daily_hash, "created_at": two_hours_ago}
            )
        too_many_day = client.post(
            "/internal/public/sos",
            headers={"X-Internal-Token": token},
            json={
                "ip_hash": daily_hash,
                "guest_category": "fire",
                "description": "Eleventh request today",
                "taluka_id": taluka_id,
            },
        )
        assert too_many_day.status_code == 429

        # 5. Global circuit breaker (>= 100 in last hour) -> 503
        now_iso = datetime.now(timezone.utc).isoformat()
        for i in range(100):
            db.tables["sos_rate_events"].append(
                {"id": f"flood-{i}", "ip_hash": f"user-{i:050d}", "created_at": now_iso}
            )
        breaker = client.post(
            "/internal/public/sos",
            headers={"X-Internal-Token": token},
            json={
                "ip_hash": "c" * 64,
                "guest_category": "flood",
                "description": "Request during global spike",
                "taluka_id": taluka_id,
            },
        )
        assert breaker.status_code == 503


def test_sos_validation_honeypot_turnstile_and_authority_ui():
    sos_route = (ROOT / "web" / "app" / "api" / "public" / "sos" / "route.ts").read_text(encoding="utf-8")
    validation = (ROOT / "web" / "lib" / "validation.ts").read_text(encoding="utf-8")
    assert "honeypot" in sos_route
    assert "received: true" in sos_route
    assert "stripHtmlTags" in validation
    assert "URL_IN_TEXT_REGEX" in validation
    assert "if (turnstileSecret && turnstileSiteKey)" in sos_route

    inc_table = (ROOT / "web" / "components" / "incidents-table.tsx").read_text(encoding="utf-8")
    inc_detail = (ROOT / "web" / "app" / "dashboard" / "incidents" / "[id]" / "page.tsx").read_text(encoding="utf-8")
    assert "Guest SOS (unverified)" in inc_table
    assert "Guest SOS (unverified)" in inc_detail
    assert "canManageStatus && incident.is_guest" in inc_detail
    assert "guest_contact_phone" in inc_detail

    robots = (ROOT / "web" / "app" / "robots.ts").read_text(encoding="utf-8")
    sitemap = (ROOT / "web" / "app" / "sitemap.ts").read_text(encoding="utf-8")
    assert '"/dashboard"' in robots and '"/admin"' in robots and '"/api"' in robots and '"/verify"' in robots
    assert '"/public/shelters"' in sitemap and '"/public/sos"' in sitemap


def test_live_supabase_anon_views_if_deployed():
    """
    If web/.env.local has live Supabase URL + anon key AND 009_public_views.sql has been applied,
    verify anon key CAN read all 6 public views and CANNOT read sensitive base tables.
    """
    import httpx

    env_path = ROOT / "web" / ".env.local"
    if not env_path.exists():
        pytest.skip("web/.env.local not present")

    env = {}
    for line in env_path.read_text(encoding="utf-8").splitlines():
        if "=" in line and not line.strip().startswith("#"):
            k, v = line.split("=", 1)
            env[k.strip()] = v.strip().strip('"').strip("'")

    supa_url = env.get("NEXT_PUBLIC_SUPABASE_URL")
    anon_key = env.get("NEXT_PUBLIC_SUPABASE_ANON_KEY")
    if not supa_url or not anon_key:
        pytest.skip("Missing NEXT_PUBLIC_SUPABASE_URL or NEXT_PUBLIC_SUPABASE_ANON_KEY")

    headers = {"apikey": anon_key, "Authorization": f"Bearer {anon_key}"}
    probe = httpx.get(
        f"{supa_url}/rest/v1/public_status?select=last_prediction_at&limit=1",
        headers=headers,
        timeout=10.0,
    )
    if probe.status_code == 404 or "does not exist" in probe.text.lower() or "schema cache" in probe.text.lower():
        pytest.skip("009_public_views.sql not yet applied to live Supabase project")

    for view_name in (
        "public_risk_latest",
        "public_alerts_active",
        "public_shelters",
        "public_incidents_verified",
        "public_weather_latest",
        "public_status",
    ):
        res = httpx.get(
            f"{supa_url}/rest/v1/{view_name}?select=*&limit=1",
            headers=headers,
            timeout=10.0,
        )
        assert res.status_code == 200, f"Anon failed on {view_name}: {res.status_code} {res.text}"

    # Anon must get 0 rows (RLS) or 401/403 (revoked) on private tables
    for private_table in (
        "profiles",
        "incidents",
        "notifications",
        "otp_codes",
        "audit_logs",
        "allocations",
        "alert_events",
        "weather_snapshots",
        "sos_rate_events",
    ):
        res = httpx.get(
            f"{supa_url}/rest/v1/{private_table}?select=*&limit=1",
            headers=headers,
            timeout=10.0,
        )
        if res.status_code == 200:
            assert res.json() == [], f"Anon unexpectedly saw rows in {private_table}!"
        else:
            assert res.status_code in (401, 403, 404)
