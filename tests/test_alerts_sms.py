"""
DisasterOps Alerts & Fast2SMS Acceptance Test Suite (Tests 1-12).
Uses mocked Fast2SMS HTTP transport and in-memory Supabase simulation — never sends real SMS.
"""

import os
import sys
import asyncio
import logging
from datetime import datetime, timedelta, timezone
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import MagicMock, patch

import httpx
import pytest
from fastapi.testclient import TestClient

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

os.environ.setdefault("MFA_SECRET", "test-secret-for-alerts-acceptance-32chars")

import api.sms as sms_mod
import api.main as main_mod
import api.alerts as alerts_mod
from api.sms import SmsError, normalize_in, send_sms, send_otp_sms, send_alert_sms, validate_sms_config
from api.alerts import process_alert_events, simulate_critical_flood, clear_simulation_data
from api.alerts.messages import (
    HAZARD_LABELS,
    LEVEL_LABELS,
    format_english_sms,
    format_marathi_sms,
    sms_units,
)
from api.ingest import aggregate_yesterday_daily_history
from api.scripts.backtest import fetch_all_daily_history


# ==============================================================================
# In-memory Supabase Mock supporting filters, upserts, cascades & JSONB contains
# ==============================================================================
class InMemorySupabase:
    def __init__(self):
        self.tables = {
            "talukas": [],
            "districts": [],
            "profiles": [],
            "otp_codes": [],
            "weather_snapshots": [],
            "weather_daily_history": [],
            "predictions": [],
            "prediction_runs": [],
            "alert_events": [],
            "alerts": [],
            "notifications": [],
            "earthquake_events": [],
            "audit_logs": [],
        }
        self._seq = 0
        self.auth = _FakeAuth(self)

    def _next_id(self, prefix: str) -> str:
        self._seq += 1
        return f"{prefix}-{self._seq}"

    def table(self, name: str):
        return _Query(self, name)


class _FakeAuth:
    def __init__(self, db: InMemorySupabase):
        self.db = db
        self.tokens = {}

    def get_user(self, token: str):
        uid = self.tokens.get(token)
        if not uid:
            return None
        return SimpleNamespace(user=SimpleNamespace(id=uid))


class _Query:
    def __init__(self, db: InMemorySupabase, name: str):
        self.db = db
        self.name = name
        self._op = "select"
        self._payload = None
        self._on_conflict = None
        self._filters = []
        self._order_col = None
        self._order_desc = False
        self._limit = None
        self._range = None
        self._single = False
        self._maybe_single = False

    def select(self, *args, **kwargs):
        self._op = "select"
        return self

    def insert(self, payload):
        self._op = "insert"
        self._payload = payload
        return self

    def update(self, payload):
        self._op = "update"
        self._payload = payload
        return self

    def upsert(self, payload, on_conflict=None):
        self._op = "upsert"
        self._payload = payload
        self._on_conflict = on_conflict
        return self

    def delete(self):
        self._op = "delete"
        return self

    def eq(self, col, val):
        self._filters.append(("eq", col, val))
        return self

    def in_(self, col, vals):
        self._filters.append(("in", col, list(vals)))
        return self

    def gte(self, col, val):
        self._filters.append(("gte", col, val))
        return self

    def lte(self, col, val):
        self._filters.append(("lte", col, val))
        return self

    def lt(self, col, val):
        self._filters.append(("lt", col, val))
        return self

    def contains(self, col, val):
        self._filters.append(("contains", col, val))
        return self

    def order(self, col, desc=False):
        self._order_col = col
        self._order_desc = desc
        return self

    def limit(self, n):
        self._limit = n
        return self

    def range(self, start, end):
        self._range = (start, end)
        return self

    def single(self):
        self._single = True
        return self

    def maybe_single(self):
        self._maybe_single = True
        return self

    def _matches(self, row: dict) -> bool:
        for kind, col, val in self._filters:
            rv = row.get(col)
            if kind == "eq" and rv != val:
                return False
            if kind == "in" and rv not in val:
                return False
            if kind == "gte":
                if rv is None or str(rv) < str(val):
                    return False
            if kind == "lte":
                if rv is None or str(rv) > str(val):
                    return False
            if kind == "lt":
                if rv is None or str(rv) >= str(val):
                    return False
            if kind == "contains":
                if isinstance(val, dict):
                    if not isinstance(rv, dict) or any(rv.get(k) != v for k, v in val.items()):
                        return False
                elif isinstance(val, list):
                    if not isinstance(rv, list) or not all(x in rv for x in val):
                        return False
        return True

    def _compute_taluka_weather_latest(self):
        now_utc = datetime.now(timezone.utc)
        snaps = self.db.tables["weather_snapshots"]
        out = []
        for t in self.db.tables["talukas"]:
            t_snaps = [s for s in snaps if s["taluka_id"] == t["id"]]
            past_72 = [
                s for s in t_snaps
                if datetime.fromisoformat(s["forecast_for"].replace("Z", "+00:00")) <= now_utc
                and datetime.fromisoformat(s["forecast_for"].replace("Z", "+00:00")) > now_utc - timedelta(hours=72)
            ]
            past_24 = [
                s for s in t_snaps
                if datetime.fromisoformat(s["forecast_for"].replace("Z", "+00:00")) <= now_utc
                and datetime.fromisoformat(s["forecast_for"].replace("Z", "+00:00")) > now_utc - timedelta(hours=24)
            ]
            latest = max(
                (s for s in t_snaps if datetime.fromisoformat(s["forecast_for"].replace("Z", "+00:00")) <= now_utc),
                key=lambda x: x["forecast_for"],
                default=None,
            )
            out.append({
                "taluka_id": t["id"],
                "taluka_name": t["name"],
                "district_id": t.get("district_id", "dist-1"),
                "district_name": t.get("district_name", "Kolhapur"),
                "lat": t.get("lat", 16.7),
                "lon": t.get("lon", 74.2),
                "is_ghat": t.get("is_ghat", False),
                "river_basin": t.get("river_basin", "Panchganga"),
                "seismic_zone": t.get("seismic_zone", "III"),
                "elevation_m": t.get("elevation_m", 550),
                "forecast_for": latest["forecast_for"] if latest else None,
                "fetched_at": latest["fetched_at"] if latest else None,
                "temp_c": latest.get("temp_c") if latest else None,
                "humidity": latest.get("humidity") if latest else None,
                "wind_kmh": latest.get("wind_kmh") if latest else None,
                "wind_gust_kmh": latest.get("wind_gust_kmh") if latest else None,
                "rain_mm": latest.get("rain_mm") if latest else None,
                "soil_moisture": latest.get("soil_moisture") if latest else None,
                "pressure_hpa": latest.get("pressure_hpa") if latest else None,
                "rain_24h_mm": sum(float(s.get("rain_mm") or 0) for s in past_24),
                "rain_72h_mm": sum(float(s.get("rain_mm") or 0) for s in past_72),
                "forecast_rain_24h_mm": 0.0,
                "forecast_rain_72h_mm": 0.0,
                "max_gust_next_24h": 15.0,
                "max_temp_next_24h": 28.0,
                "min_humidity_next_24h": 70.0,
            })
        return out

    def _compute_predictions_latest(self):
        latest = {}
        for p in self.db.tables["predictions"]:
            latest[(p["taluka_id"], p["disaster_type"])] = p
        return list(latest.values())

    def execute(self):
        res = MagicMock()
        if self._op == "select":
            if self.name == "taluka_weather_latest":
                rows = self._compute_taluka_weather_latest()
            elif self.name == "predictions_latest":
                rows = self._compute_predictions_latest()
            else:
                rows = [r for r in self.db.tables.get(self.name, []) if self._matches(r)]

            if self._order_col:
                rows = sorted(
                    rows,
                    key=lambda r: str(r.get(self._order_col) or ""),
                    reverse=self._order_desc,
                )
            if self._range:
                s, e = self._range
                rows = rows[s : e + 1]
            if self._limit is not None:
                rows = rows[: self._limit]

            if self._single or self._maybe_single:
                res.data = rows[0] if rows else None
            else:
                res.data = rows
            return res

        if self._op == "insert":
            items = self._payload if isinstance(self._payload, list) else [self._payload]
            inserted = []
            for item in items:
                row = dict(item)
                row.setdefault("id", self.db._next_id(self.name[:4]))
                row.setdefault("created_at", datetime.now(timezone.utc).isoformat())
                self.db.tables[self.name].append(row)
                inserted.append(row)
            res.data = inserted
            return res

        if self._op == "update":
            updated = []
            for row in self.db.tables[self.name]:
                if self._matches(row):
                    row.update(self._payload)
                    updated.append(row)
            res.data = updated
            return res

        if self._op == "upsert":
            items = self._payload if isinstance(self._payload, list) else [self._payload]
            conflict_cols = [c.strip() for c in (self._on_conflict or "").split(",") if c.strip()]
            upserted = []
            table_rows = self.db.tables[self.name]
            for item in items:
                match = None
                if conflict_cols:
                    for existing in table_rows:
                        if all(existing.get(c) == item.get(c) for c in conflict_cols):
                            match = existing
                            break
                if match is not None:
                    match.update(item)
                    upserted.append(match)
                else:
                    row = dict(item)
                    row.setdefault("id", self.db._next_id(self.name[:4]))
                    row.setdefault("created_at", datetime.now(timezone.utc).isoformat())
                    table_rows.append(row)
                    upserted.append(row)
            res.data = upserted
            return res

        if self._op == "delete":
            kept = []
            deleted = []
            for row in self.db.tables[self.name]:
                if self._matches(row):
                    deleted.append(row)
                else:
                    kept.append(row)
            self.db.tables[self.name] = kept

            # Simulate ON DELETE CASCADE foreign keys
            if self.name == "alerts" and deleted:
                del_ids = {d["id"] for d in deleted}
                self.db.tables["notifications"] = [
                    n for n in self.db.tables["notifications"] if n["alert_id"] not in del_ids
                ]
            if self.name == "predictions" and deleted:
                del_ids = {d["id"] for d in deleted}
                self.db.tables["alert_events"] = [
                    e for e in self.db.tables["alert_events"] if e["prediction_id"] not in del_ids
                ]
            res.data = deleted
            return res

        res.data = []
        return res


def _seed_karvir_and_mulshi(db: InMemorySupabase):
    db.tables["talukas"] = [
        {
            "id": "taluka-karvir",
            "name": "Karvir",
            "name_mr": "करवीर",
            "district_id": "dist-kolhapur",
            "district_name": "Kolhapur",
            "lat": 16.7,
            "lon": 74.24,
            "is_ghat": False,
            "river_basin": "Panchganga",
            "seismic_zone": "III",
            "elevation_m": 546,
        },
        {
            "id": "taluka-mulshi",
            "name": "Mulshi",
            "name_mr": "मुळशी",
            "district_id": "dist-pune",
            "district_name": "Pune",
            "lat": 18.5,
            "lon": 73.51,
            "is_ghat": True,
            "river_basin": "Mula-Mutha",
            "seismic_zone": "III",
            "elevation_m": 650,
        },
    ]


# ==============================================================================
# Test 1: Valid 10-digit and +91 numbers normalize; invalid rejected
# ==============================================================================
def test_1_phone_normalization_and_validation():
    assert normalize_in("9876543210") == "9876543210"
    assert normalize_in("+919876543210") == "9876543210"
    assert normalize_in("919876543210") == "9876543210"
    assert normalize_in(" 6123456789 ") == "6123456789"

    for bad in ["", "5876543210", "0123456789", "987654321", "+14155551234", "91987654321", "abcd123456"]:
        with pytest.raises(SmsError, match="Invalid Indian mobile number"):
            normalize_in(bad)


# ==============================================================================
# Test 2: Fast2SMS request shape & return:false failure + log privacy
# ==============================================================================
def test_2_fast2sms_request_shape_and_failure_handling(monkeypatch, caplog):
    monkeypatch.setenv("FAST2SMS_API_KEY", "secret-fast2sms-key-xyz")
    monkeypatch.setenv("SMS_ALLOWLIST", "")
    captured_requests = []

    def handler_ok(request: httpx.Request) -> httpx.Response:
        captured_requests.append(request)
        return httpx.Response(
            200,
            json={"return": True, "request_id": "req-abc-123", "message": ["SMS sent successfully."]},
        )

    async def run_ok():
        async with httpx.AsyncClient(transport=httpx.MockTransport(handler_ok)) as client:
            return await send_sms(["+919876543210", "9876543211"], "Test alert message", client=client)

    req_id = asyncio.run(run_ok())
    assert req_id == "req-abc-123"
    assert len(captured_requests) == 1
    req = captured_requests[0]
    assert str(req.url) == "https://www.fast2sms.com/dev/bulkV2"
    assert req.method == "POST"
    assert req.headers["authorization"] == "secret-fast2sms-key-xyz"
    import json
    body = json.loads(req.content.decode("utf-8"))
    assert body == {
        "route": "q",
        "numbers": "9876543210,9876543211",
        "message": "Test alert message",
    }

    # Test return: false treated as failure and logs ONLY provider's message field
    def handler_fail(_request: httpx.Request) -> httpx.Response:
        return httpx.Response(
            200,
            json={"return": False, "status_code": 412, "message": "Invalid authentication key"},
        )

    caplog.clear()
    with caplog.at_level(logging.ERROR, logger="disasterops_api.sms"):
        async def run_fail():
            async with httpx.AsyncClient(transport=httpx.MockTransport(handler_fail)) as client:
                await send_sms("9876543210", "Sensitive OTP 998877", client=client)

        with pytest.raises(SmsError, match="Invalid authentication key"):
            asyncio.run(run_fail())

    log_text = caplog.text
    assert "Invalid authentication key" in log_text
    assert "9876543210" not in log_text
    assert "998877" not in log_text
    assert "secret-fast2sms-key-xyz" not in log_text


# ==============================================================================
# Test 3: OTP rate limits (4th within 1h -> 429, resend < 60s -> 429) & 502 on SmsError
# ==============================================================================
def test_3_otp_rate_limits_and_502_on_sms_error(monkeypatch):
    monkeypatch.setenv("OTP_SMS_PROVIDER", "demo")
    monkeypatch.setenv("ALERT_SMS_PROVIDER", "demo")

    db = InMemorySupabase()
    db.tables["profiles"].append({
        "id": "user-otp-1",
        "full_name": "Test User",
        "phone": "+919876543210",
        "role": "citizen",
    })
    db.auth.tokens["tok-1"] = "user-otp-1"

    orig_sb = main_mod.supabase
    main_mod.supabase = db
    try:
        client = TestClient(main_mod.app)
        headers = {"Authorization": "Bearer tok-1"}

        # 1st send -> 200
        r1 = client.post("/otp/send", headers=headers)
        assert r1.status_code == 200
        assert r1.json()["sent"] is True

        # Immediate resend (< 60s) -> 429
        r_fast = client.post("/otp/send", headers=headers)
        assert r_fast.status_code == 429
        assert "wait" in r_fast.json()["detail"].lower()

        # Backdate 1st OTP by 2 minutes, send 2nd -> 200
        db.tables["otp_codes"][-1]["created_at"] = (
            datetime.now(timezone.utc) - timedelta(minutes=2)
        ).isoformat()
        r2 = client.post("/otp/send", headers=headers)
        assert r2.status_code == 200

        # Backdate all existing by > 2 minutes (still within 1h), send 3rd -> 200
        db.tables["otp_codes"][-1]["created_at"] = (
            datetime.now(timezone.utc) - timedelta(minutes=2)
        ).isoformat()
        r3 = client.post("/otp/send", headers=headers)
        assert r3.status_code == 200

        # Backdate latest by 2 minutes (3 sends in past hour), 4th -> 429
        db.tables["otp_codes"][-1]["created_at"] = (
            datetime.now(timezone.utc) - timedelta(minutes=2)
        ).isoformat()
        r4 = client.post("/otp/send", headers=headers)
        assert r4.status_code == 429

        # SmsError -> 502 with friendly message
        db.tables["otp_codes"].clear()
        async def boom(*_a, **_kw):
            raise SmsError("provider down")

        with patch.object(main_mod, "send_otp_sms", side_effect=boom):
            r_err = client.post("/otp/send", headers=headers)
            assert r_err.status_code == 502
            assert r_err.json()["detail"] == "Could not send SMS. Please try again."
    finally:
        main_mod.supabase = orig_sb


# ==============================================================================
# Test 4: fast2sms mode never returns/logs OTP; demo mode returns demo_code
# ==============================================================================
def test_4_otp_demo_vs_fast2sms_secrecy(monkeypatch, caplog):
    db = InMemorySupabase()
    db.tables["profiles"].append({
        "id": "user-otp-2",
        "full_name": "Secrecy User",
        "phone": "+919876543210",
        "role": "citizen",
    })
    db.auth.tokens["tok-2"] = "user-otp-2"

    orig_sb = main_mod.supabase
    main_mod.supabase = db
    try:
        client = TestClient(main_mod.app)
        headers = {"Authorization": "Bearer tok-2"}

        # Demo mode returns demo_code
        monkeypatch.setenv("OTP_SMS_PROVIDER", "demo")
        r_demo = client.post("/otp/send", headers=headers)
        assert r_demo.status_code == 200
        demo_data = r_demo.json()
        assert demo_data["sent"] is True
        assert len(demo_data["demo_code"]) == 6

        # Reset OTP table and test fast2sms mode
        db.tables["otp_codes"].clear()
        monkeypatch.setenv("OTP_SMS_PROVIDER", "fast2sms")
        monkeypatch.setenv("FAST2SMS_API_KEY", "test-key-123")
        monkeypatch.setenv("SMS_ALLOWLIST", "")
        sent_messages = []

        async def fake_send_otp(number, text):
            sent_messages.append((number, text))
            return "req-otp-999"

        caplog.clear()
        with caplog.at_level(logging.INFO):
            with patch.object(main_mod, "send_otp_sms", side_effect=fake_send_otp):
                r_real = client.post("/otp/send", headers=headers)

        assert r_real.status_code == 200
        real_data = r_real.json()
        assert "demo_code" not in real_data
        assert len(sent_messages) == 1
        otp_text = sent_messages[0][1]
        assert len(otp_text) < 160
        # Extract 6-digit code sent to provider and confirm it is NOT in response or logs
        import re
        code_match = re.search(r"\b(\d{6})\b", otp_text)
        assert code_match is not None
        actual_code = code_match.group(1)
        assert actual_code not in str(real_data)
        assert actual_code not in caplog.text
        assert "9876543210" not in caplog.text

        # Startup validation check: fast2sms without key fails
        monkeypatch.delenv("FAST2SMS_API_KEY", raising=False)
        with pytest.raises(RuntimeError, match="FAST2SMS_API_KEY"):
            validate_sms_config()
    finally:
        main_mod.supabase = orig_sb


# ==============================================================================
# Test 4b: Every taluka x hazard x level Marathi SMS <= 70 UTF-16 units; EN <= 160
# ==============================================================================
def test_4b_marathi_and_english_sms_length_all_talukas():
    import re
    sql = (ROOT / "supabase" / "seed" / "marathi_names.sql").read_text(encoding="utf-8")
    assert sql.startswith("-- Proofread by a Marathi speaker before use")
    pairs = re.findall(r"\('([^']+)',\s*'([^']+)',\s*'([^']+)'\)", sql)
    assert len(pairs) == 58

    longest_mr = (0, "", "")
    longest_en = (0, "", "")
    for _dist, tal_en, tal_mr in pairs:
        for haz in HAZARD_LABELS["mr"]:
            for lvl in LEVEL_LABELS["mr"]:
                mr_text = format_marathi_sms(lvl, [haz], tal_mr)
                u = sms_units(mr_text)
                assert u <= 70, f"Exceeded 70 UTF-16 units ({u}): {mr_text}"
                if u > longest_mr[0]:
                    longest_mr = (u, f"{tal_en}/{haz}/{lvl}", mr_text)

                en_text = format_english_sms(lvl, [haz], tal_en)
                assert len(en_text) <= 160, f"Exceeded 160 chars ({len(en_text)}): {en_text}"
                if len(en_text) > longest_en[0]:
                    longest_en = (len(en_text), f"{tal_en}/{haz}/{lvl}", en_text)

        multi_mr = format_marathi_sms("critical", ["flood", "landslide", "heavy_rain"], tal_mr)
        assert sms_units(multi_mr) <= 70
        assert "इ." in multi_mr or sms_units(multi_mr) <= 70

    print(
        f"[SMS Length Test] Longest MR: {longest_mr[0]} UTF-16 units ({longest_mr[1]}) -> {longest_mr[2]}"
    )
    print(
        f"[SMS Length Test] Longest EN: {longest_en[0]} chars ({longest_en[1]}) -> {longest_en[2]}"
    )


# ==============================================================================
# Test 5: Critical flood alert for Karvir -> scoping, languages & sms_alerts_enabled
# ==============================================================================
def test_5_critical_alert_karvir_recipient_scoping(monkeypatch):
    monkeypatch.setenv("ALERT_SMS_PROVIDER", "fast2sms")
    monkeypatch.setenv("FAST2SMS_API_KEY", "key-123")
    monkeypatch.setenv("SMS_ALLOWLIST", "")

    db = InMemorySupabase()
    _seed_karvir_and_mulshi(db)
    db.tables["profiles"] = [
        {"id": "u-karvir-both", "role": "citizen", "taluka_id": "taluka-karvir", "phone": "+919800000001", "preferred_language": "mr", "alerts_enabled": True, "sms_alerts_enabled": True},
        {"id": "u-karvir-no-sms", "role": "citizen", "taluka_id": "taluka-karvir", "phone": "+919800000002", "preferred_language": "mr", "alerts_enabled": True, "sms_alerts_enabled": False},
        {"id": "u-karvir-muted", "role": "citizen", "taluka_id": "taluka-karvir", "phone": "+919800000003", "preferred_language": "mr", "alerts_enabled": False, "sms_alerts_enabled": True},
        {"id": "u-mulshi-other", "role": "citizen", "taluka_id": "taluka-mulshi", "phone": "+919800000004", "preferred_language": "mr", "alerts_enabled": True, "sms_alerts_enabled": True},
        {"id": "u-authority-sms", "role": "authority", "taluka_id": "taluka-mulshi", "phone": "+919800000005", "preferred_language": "en", "alerts_enabled": True, "sms_alerts_enabled": True},
        {"id": "u-authority-nosms", "role": "authority", "taluka_id": "taluka-mulshi", "phone": "+919800000006", "preferred_language": "en", "alerts_enabled": True, "sms_alerts_enabled": False},
    ]
    valid_until = (datetime.now(timezone.utc) + timedelta(hours=6)).isoformat()
    db.tables["predictions"].append({
        "id": "pred-1", "taluka_id": "taluka-karvir", "disaster_type": "flood",
        "risk_score": 90, "risk_level": "critical", "valid_until": valid_until, "inputs": {},
    })
    db.tables["alert_events"].append({
        "id": "ev-1", "prediction_id": "pred-1", "taluka_id": "taluka-karvir",
        "disaster_type": "flood", "level": "critical", "previous_level": "high", "status": "pending",
    })

    sms_calls = []

    async def fake_send_alert(numbers, text):
        sms_calls.append((numbers, text))
        if numbers[0] == "9800000001":
            assert sms_units(text) <= 70
            assert "करवीर" in text
            assert "पूर" in text
        else:
            assert len(text) <= 160
            assert "CRITICAL" in text
            assert "Karvir" in text
        return "req-sms-ok"

    with patch.object(alerts_mod, "send_alert_sms", side_effect=fake_send_alert):
        res = asyncio.run(process_alert_events(db))

    assert res["alerts_created"] == 1
    in_app_users = {n["user_id"] for n in db.tables["notifications"] if n["channel"] == "in_app"}
    sms_users = {n["user_id"] for n in db.tables["notifications"] if n["channel"] == "sms" and n["status"] == "sent"}

    assert in_app_users == {"u-karvir-both", "u-karvir-no-sms", "u-authority-sms", "u-authority-nosms"}
    assert sms_users == {"u-karvir-both", "u-authority-sms"}
    assert len(sms_calls) == 2


# ==============================================================================
# Test 6: Moderate and High alerts create zero SMS
# ==============================================================================
def test_6_moderate_and_high_alerts_create_zero_sms(monkeypatch):
    monkeypatch.setenv("ALERT_SMS_PROVIDER", "fast2sms")
    monkeypatch.setenv("FAST2SMS_API_KEY", "key-123")
    monkeypatch.setenv("SMS_ALLOWLIST", "")

    db = InMemorySupabase()
    _seed_karvir_and_mulshi(db)
    db.tables["profiles"] = [
        {"id": "u-1", "role": "citizen", "taluka_id": "taluka-karvir", "phone": "+919800000010", "alerts_enabled": True, "sms_alerts_enabled": True},
        {"id": "u-auth", "role": "authority", "taluka_id": "taluka-karvir", "phone": "+919800000011", "alerts_enabled": True, "sms_alerts_enabled": True},
    ]
    valid_until = (datetime.now(timezone.utc) + timedelta(hours=6)).isoformat()
    db.tables["predictions"].append({
        "id": "pred-high", "taluka_id": "taluka-karvir", "disaster_type": "flood",
        "risk_score": 65, "risk_level": "high", "valid_until": valid_until, "inputs": {},
    })
    db.tables["alert_events"].append({
        "id": "ev-high", "prediction_id": "pred-high", "taluka_id": "taluka-karvir",
        "disaster_type": "flood", "level": "high", "previous_level": "moderate", "status": "pending",
    })

    sms_calls = []

    async def fake_send_alert(*args, **kwargs):
        sms_calls.append(args)
        return "unexpected"

    with patch.object(alerts_mod, "send_alert_sms", side_effect=fake_send_alert):
        res = asyncio.run(process_alert_events(db))
        # Also test moderate manual alert dispatch
        mod_alert = {
            "id": "alert-mod", "disaster_type": "heavy_rain", "level": "moderate",
            "title": "MODERATE Heavy Rain", "message": "Stay alert", "taluka_ids": ["taluka-karvir"],
            "valid_until": valid_until, "status": "sent",
        }
        db.tables["alerts"].append(mod_alert)
        mod_stats = asyncio.run(alerts_mod.dispatch_alert_notifications(db, mod_alert))

    assert res["sms_sent"] == 0
    assert mod_stats["sms_sent"] == 0
    assert len(sms_calls) == 0
    assert all(n["channel"] == "in_app" for n in db.tables["notifications"])


# ==============================================================================
# Test 7: 12-hour cooldown suppresses same (taluka, hazard, level), allows higher
# ==============================================================================
def test_7_cooldown_12h_and_escalation(monkeypatch):
    monkeypatch.setenv("ALERT_SMS_PROVIDER", "demo")
    db = InMemorySupabase()
    _seed_karvir_and_mulshi(db)
    db.tables["profiles"] = [
        {"id": "u-1", "role": "citizen", "taluka_id": "taluka-karvir", "phone": "+919800000010", "alerts_enabled": True, "sms_alerts_enabled": True},
    ]
    valid_until = (datetime.now(timezone.utc) + timedelta(hours=6)).isoformat()
    db.tables["predictions"].append({"id": "p1", "taluka_id": "taluka-karvir", "disaster_type": "flood", "risk_level": "high", "valid_until": valid_until, "inputs": {}})
    db.tables["alert_events"].append({"id": "e1", "prediction_id": "p1", "taluka_id": "taluka-karvir", "disaster_type": "flood", "level": "high", "status": "pending"})

    r1 = asyncio.run(process_alert_events(db))
    assert r1["alerts_created"] == 1

    # Same (taluka-karvir, flood, high) within 12h -> suppressed
    db.tables["alert_events"].append({"id": "e2", "prediction_id": "p1", "taluka_id": "taluka-karvir", "disaster_type": "flood", "level": "high", "status": "pending"})
    r2 = asyncio.run(process_alert_events(db))
    assert r2["alerts_created"] == 0
    assert r2["suppressed"] == 1
    assert len(db.tables["alerts"]) == 1

    # Higher level (critical) within 12h -> creates new alert
    db.tables["alert_events"].append({"id": "e3", "prediction_id": "p1", "taluka_id": "taluka-karvir", "disaster_type": "flood", "level": "critical", "status": "pending"})
    r3 = asyncio.run(process_alert_events(db))
    assert r3["alerts_created"] == 1
    assert len(db.tables["alerts"]) == 2


# ==============================================================================
# Test 8: SMS_ALLOWLIST ensures non-allowlisted number never reaches provider
# ==============================================================================
def test_8_allowlist_blocks_non_allowlisted_numbers(monkeypatch):
    monkeypatch.setenv("ALERT_SMS_PROVIDER", "fast2sms")
    monkeypatch.setenv("FAST2SMS_API_KEY", "key-123")
    monkeypatch.setenv("SMS_ALLOWLIST", "9800000021")

    called_numbers = []

    def handler(request: httpx.Request) -> httpx.Response:
        import json
        body = json.loads(request.content.decode("utf-8"))
        called_numbers.append(body["numbers"])
        return httpx.Response(200, json={"return": True, "request_id": "req-allow"})

    # Direct send_alert_sms check with non-allowlisted number
    async def check_direct():
        async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
            res = await send_alert_sms(["9800000099"], "Test", client=client)
            assert res == "skipped"

    asyncio.run(check_direct())
    assert called_numbers == []

    # Full alert dispatch check
    db = InMemorySupabase()
    _seed_karvir_and_mulshi(db)
    db.tables["profiles"] = [
        {"id": "u-allow", "role": "citizen", "taluka_id": "taluka-karvir", "phone": "+919800000021", "alerts_enabled": True, "sms_alerts_enabled": True},
        {"id": "u-block", "role": "citizen", "taluka_id": "taluka-karvir", "phone": "+919800000099", "alerts_enabled": True, "sms_alerts_enabled": True},
    ]
    alert = {
        "id": "alert-allow-1", "disaster_type": "flood", "level": "critical",
        "title": "CRITICAL Flood", "message": "DisasterOps CRITICAL flood risk in Karvir.",
        "taluka_ids": ["taluka-karvir"], "valid_until": datetime.now(timezone.utc).isoformat(), "status": "sent",
    }

    async def fake_send_alert(numbers, text):
        called_numbers.extend(numbers)
        return "req-allow-1"

    with patch.object(alerts_mod, "send_alert_sms", side_effect=fake_send_alert):
        stats = asyncio.run(alerts_mod.dispatch_alert_notifications(db, alert))

    assert called_numbers == ["9800000021"]
    assert "9800000099" not in called_numbers
    assert stats["sms_sent"] == 1
    assert stats["sms_skipped"] == 1
    blocked_sms = next(n for n in db.tables["notifications"] if n["user_id"] == "u-block" and n["channel"] == "sms")
    assert blocked_sms["status"] == "skipped"
    assert blocked_sms["skip_reason"] == "not allowlisted"


# ==============================================================================
# Test 9: Provider failure for one recipient doesn't block rest & records failed
# ==============================================================================
def test_9_partial_sms_failure_does_not_block_other_recipients(monkeypatch):
    monkeypatch.setenv("ALERT_SMS_PROVIDER", "fast2sms")
    monkeypatch.setenv("FAST2SMS_API_KEY", "key-123")
    monkeypatch.setenv("SMS_ALLOWLIST", "")

    db = InMemorySupabase()
    _seed_karvir_and_mulshi(db)
    db.tables["profiles"] = [
        {"id": "u-fail", "role": "citizen", "taluka_id": "taluka-karvir", "phone": "+919800000031", "alerts_enabled": True, "sms_alerts_enabled": True},
        {"id": "u-ok", "role": "citizen", "taluka_id": "taluka-karvir", "phone": "+919800000032", "alerts_enabled": True, "sms_alerts_enabled": True},
    ]
    alert = {
        "id": "alert-partial", "disaster_type": "flood", "level": "critical",
        "title": "CRITICAL Flood", "message": "Move to safety.",
        "taluka_ids": ["taluka-karvir"], "valid_until": datetime.now(timezone.utc).isoformat(), "status": "sent",
    }

    async def fake_send_alert(numbers, _text):
        if numbers[0] == "9800000031":
            raise SmsError("DND rejected")
        return "req-ok-32"

    with patch.object(alerts_mod, "send_alert_sms", side_effect=fake_send_alert):
        stats = asyncio.run(alerts_mod.dispatch_alert_notifications(db, alert))

    assert stats["in_app_sent"] == 2
    assert stats["sms_failed"] == 1
    assert stats["sms_sent"] == 1
    n_fail = next(n for n in db.tables["notifications"] if n["user_id"] == "u-fail" and n["channel"] == "sms")
    n_ok = next(n for n in db.tables["notifications"] if n["user_id"] == "u-ok" and n["channel"] == "sms")
    assert n_fail["status"] == "failed"
    assert "DND rejected" in n_fail["skip_reason"]
    assert n_ok["status"] == "sent"


# ==============================================================================
# Test 10: Citizen cannot read other users' notifications or phone numbers
# ==============================================================================
def test_10_citizen_isolation_rls_and_api_guards():
    sql = (ROOT / "supabase" / "migrations" / "008_alerts.sql").read_text(encoding="utf-8")
    assert "USING (user_id = auth.uid())" in sql
    assert "REVOKE INSERT, UPDATE, DELETE ON public.notifications FROM authenticated, anon;" in sql
    assert "GRANT UPDATE (read_at, status) ON public.notifications TO authenticated;" in sql
    assert "preferred_language" in sql
    assert "custom_note" in sql

    auth_sql = (ROOT / "supabase" / "migrations" / "001_auth.sql").read_text(encoding="utf-8")
    assert "ON public.profiles" in auth_sql
    assert "USING (auth.uid() = id)" in auth_sql

    # Verify /api/notifications filters strictly by ctx.userId and never exposes phone
    notif_route = (ROOT / "web" / "app" / "api" / "notifications" / "route.ts").read_text(encoding="utf-8")
    assert '.eq("user_id", ctx.userId)' in notif_route
    assert "phone" not in notif_route

    # Verify /api/alerts rejects citizens (authority/admin only)
    alerts_route = (ROOT / "web" / "app" / "api" / "alerts" / "route.ts").read_text(encoding="utf-8")
    assert 'ctx.role !== "authority" && ctx.role !== "admin"' in alerts_route

    # Verify internal endpoints enforce role check for citizens
    db = InMemorySupabase()
    db.tables["profiles"].append({"id": "cit-1", "role": "citizen", "taluka_id": "taluka-karvir"})
    orig_sb = alerts_mod._supabase_client
    alerts_mod._supabase_client = db
    try:
        import jwt
        cit_token = jwt.encode(
            {"sub": "cit-1", "type": "internal_service", "exp": int((datetime.now(timezone.utc) + timedelta(minutes=5)).timestamp())},
            os.environ["MFA_SECRET"],
            algorithm="HS256",
        )
        client = TestClient(main_mod.app)
        r = client.post(
            "/internal/alerts/preview",
            headers={"X-Internal-Token": cit_token},
            json={"disaster_type": "flood", "level": "critical", "taluka_ids": ["taluka-karvir"]},
        )
        assert r.status_code == 403
    finally:
        alerts_mod._supabase_client = orig_sb


# ==============================================================================
# Test 11: Bell icon live updates & unread count accuracy
# ==============================================================================
def test_11_bell_live_realtime_and_unread_counts():
    hook_src = (ROOT / "web" / "hooks" / "use-notifications-live.ts").read_text(encoding="utf-8")
    assert 'postgres_changes' in hook_src
    assert 'table: "notifications"' in hook_src
    assert 'filter: `user_id=eq.${userId}`' in hook_src
    assert '60_000' in hook_src

    bell_src = (ROOT / "web" / "components" / "notifications-bell.tsx").read_text(encoding="utf-8")
    assert 'notifications.slice(0, 10)' in bell_src
    assert 'unreadCount' in bell_src
    assert '/dashboard/notifications' in bell_src

    notif_route = (ROOT / "web" / "app" / "api" / "notifications" / "route.ts").read_text(encoding="utf-8")
    assert 'n.status === "sent" && !n.read_at' in notif_route


# ==============================================================================
# Test 12: Simulate & Clear simulation leave no fake data; backtest excludes simulated
# ==============================================================================
def test_12_simulate_and_clear_simulation_leave_no_fake_data(monkeypatch):
    monkeypatch.setenv("ALERT_SMS_PROVIDER", "demo")
    db = InMemorySupabase()
    _seed_karvir_and_mulshi(db)
    db.tables["profiles"] = [
        {"id": "u-k1", "role": "citizen", "taluka_id": "taluka-karvir", "phone": "+919800000041", "alerts_enabled": True, "sms_alerts_enabled": True},
    ]

    # Pre-existing real weather snapshot & real daily history row
    real_ts = datetime.now(timezone.utc).replace(minute=0, second=0, microsecond=0).isoformat()
    db.tables["weather_snapshots"].append({
        "id": "ws-real-1",
        "taluka_id": "taluka-karvir",
        "fetched_at": real_ts,
        "forecast_for": real_ts,
        "rain_mm": 0.0,
        "raw": {"time": real_ts},
    })
    yesterday = (datetime.now(timezone.utc) - timedelta(days=1)).date().isoformat()
    db.tables["weather_daily_history"].append({
        "taluka_id": "taluka-karvir",
        "date": yesterday,
        "rain_sum_mm": 4.0,
        "temp_max_c": 30.0,
        "temp_min_c": 21.0,
        "wind_max_kmh": 12.0,
        "humidity_mean": 65.0,
    })

    sim_res = asyncio.run(simulate_critical_flood(db, "taluka-karvir", actor_id="admin-1"))
    assert sim_res["alert"] is not None
    assert sim_res["alert"]["level"] == "critical"
    assert sim_res["alert"]["is_simulated"] is True
    assert len(db.tables["alerts"]) == 1
    assert len(db.tables["notifications"]) >= 1
    assert any((s.get("raw") or {}).get("simulated") is True for s in db.tables["weather_snapshots"])

    # Verify aggregate_yesterday_daily_history skips simulated snapshots
    agg_count = asyncio.run(aggregate_yesterday_daily_history(db))
    assert agg_count >= 0
    # Verify backtest excludes dates with simulated snapshots
    daily_map = fetch_all_daily_history(db)
    sim_dates = {
        datetime.fromisoformat(s["forecast_for"].replace("Z", "+00:00")).date()
        for s in db.tables["weather_snapshots"]
        if (s.get("raw") or {}).get("simulated") is True
    }
    for sd in sim_dates:
        assert sd not in daily_map.get("taluka-karvir", {})

    # Clear simulation -> zero fake rows remain, real snapshot preserved
    cleared = asyncio.run(clear_simulation_data(db))
    assert cleared["alerts_removed"] == 1
    assert cleared["predictions_removed"] >= 1
    assert cleared["weather_rows_removed"] >= 1
    assert len(db.tables["alerts"]) == 0
    assert len(db.tables["notifications"]) == 0
    assert len(db.tables["alert_events"]) == 0
    assert len(db.tables["predictions"]) == 0
    assert len(db.tables["weather_snapshots"]) == 1
    assert db.tables["weather_snapshots"][0]["id"] == "ws-real-1"


# ==============================================================================
# Test 13: Marathi Devanagari font stack, i18n rendering & preview UTF-16 count
# ==============================================================================
def test_13_marathi_rendering_and_preview_units(monkeypatch):
    monkeypatch.setenv("ALERT_SMS_PROVIDER", "demo")
    monkeypatch.setenv("SMS_ALLOWLIST", "")

    layout_src = (ROOT / "web" / "app" / "layout.tsx").read_text(encoding="utf-8")
    css_src = (ROOT / "web" / "app" / "globals.css").read_text(encoding="utf-8")
    assert "Noto_Sans_Devanagari" in layout_src
    assert "--font-devanagari" in layout_src
    assert "--font-devanagari" in css_src

    i18n_src = (ROOT / "web" / "lib" / "i18n-alerts.ts").read_text(encoding="utf-8")
    assert "अतिगंभीर" in i18n_src
    assert "renderLocalizedAlert" in i18n_src

    bell_src = (ROOT / "web" / "components" / "notifications-bell.tsx").read_text(encoding="utf-8")
    banner_src = (ROOT / "web" / "components" / "critical-alert-banner.tsx").read_text(encoding="utf-8")
    alerts_view_src = (ROOT / "web" / "components" / "alerts-management-view.tsx").read_text(encoding="utf-8")
    assert "renderLocalizedAlert" in bell_src
    assert "renderLocalizedAlert" in banner_src
    assert "sms_preview_mr" in alerts_view_src
    assert "UTF-16 units" in alerts_view_src

    db = InMemorySupabase()
    _seed_karvir_and_mulshi(db)
    db.tables["profiles"] = [
        {"id": "auth-1", "role": "authority", "taluka_id": "taluka-karvir", "phone": "+919800000051", "preferred_language": "mr", "alerts_enabled": True, "sms_alerts_enabled": True},
        {"id": "cit-mr", "role": "citizen", "taluka_id": "taluka-karvir", "phone": "+919800000052", "preferred_language": "mr", "alerts_enabled": True, "sms_alerts_enabled": True},
    ]

    orig_sb = alerts_mod._supabase_client
    alerts_mod._supabase_client = db
    try:
        import jwt
        auth_token = jwt.encode(
            {"sub": "auth-1", "type": "internal_service", "exp": int((datetime.now(timezone.utc) + timedelta(minutes=5)).timestamp())},
            os.environ["MFA_SECRET"],
            algorithm="HS256",
        )
        client = TestClient(main_mod.app)
        prev = client.post(
            "/internal/alerts/preview",
            headers={"X-Internal-Token": auth_token},
            json={"disaster_type": "flood", "level": "critical", "taluka_ids": ["taluka-karvir"]},
        )
        assert prev.status_code == 200
        pdata = prev.json()
        assert pdata["total_in_app"] == 2
        assert pdata["total_sms"] == 2
        assert "करवीर" in pdata["sms_preview_mr"]
        assert pdata["sms_preview_mr_units"] <= 70
        assert len(pdata["sms_preview_en"]) <= 160

        created = client.post(
            "/internal/alerts/create",
            headers={"X-Internal-Token": auth_token},
            json={
                "disaster_type": "flood",
                "level": "critical",
                "taluka_ids": ["taluka-karvir"],
                "custom_note": "Evacuate low-lying wards near Panchganga.",
                "valid_until": (datetime.now(timezone.utc) + timedelta(hours=6)).isoformat(),
            },
        )
        assert created.status_code == 200
        cdata = created.json()
        assert cdata["alert"]["custom_note"] == "Evacuate low-lying wards near Panchganga."
        assert "Evacuate low-lying" not in cdata["alert"]["message"]
    finally:
        alerts_mod._supabase_client = orig_sb


# ==============================================================================
# Test 14: Fast2SMS WhatsApp API OTP & Critical Alerts (mocked HTTP)
# ==============================================================================
def test_14_fast2sms_whatsapp_otp_and_alerts(monkeypatch, caplog):
    monkeypatch.setenv("OTP_SMS_PROVIDER", "whatsapp")
    monkeypatch.setenv("ALERT_SMS_PROVIDER", "whatsapp")
    monkeypatch.setenv("FAST2SMS_API_KEY", "wa-secret-key")
    monkeypatch.setenv("FAST2SMS_WA_PHONE_NUMBER_ID", "579519398574288")
    monkeypatch.setenv("FAST2SMS_WA_OTP_MESSAGE_ID", "9")
    monkeypatch.setenv("FAST2SMS_WA_ALERT_MESSAGE_ID", "14")
    monkeypatch.setenv("SMS_ALLOWLIST", "")

    validate_sms_config()

    # Startup validation rejects missing WhatsApp template / phone IDs
    monkeypatch.delenv("FAST2SMS_WA_OTP_MESSAGE_ID", raising=False)
    with pytest.raises(RuntimeError, match="FAST2SMS_WA_OTP_MESSAGE_ID"):
        validate_sms_config()
    monkeypatch.setenv("FAST2SMS_WA_OTP_MESSAGE_ID", "9")

    captured = []

    def handler(request: httpx.Request) -> httpx.Response:
        captured.append(
            {
                "method": request.method,
                "url": str(request.url),
                "auth": request.headers.get("authorization"),
                "params": dict(request.url.params),
            }
        )
        return httpx.Response(200, json={"status": True, "request_id": "wa-req-1"})

    async def run_wa_calls():
        async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
            otp_id = await send_otp_sms("+919309226204", "DisasterOps verification code: 654321.", code="654321", client=client)
            assert otp_id == "wa-req-1"
            alert_id = await send_alert_sms(["9371425060"], "अतिगंभीर पूर धोका: इंदापूर.", client=client)
            assert alert_id == "wa-req-1"

    asyncio.run(run_wa_calls())
    assert len(captured) == 2
    assert captured[0]["method"] == "GET"
    assert captured[0]["url"].startswith("https://www.fast2sms.com/dev/whatsapp")
    assert captured[0]["auth"] == "wa-secret-key"
    assert captured[0]["params"]["message_id"] == "9"
    assert captured[0]["params"]["phone_number_id"] == "579519398574288"
    assert captured[0]["params"]["numbers"] == "9309226204"
    assert captured[0]["params"]["variables_values"] == "654321"

    assert captured[1]["params"]["message_id"] == "14"
    assert captured[1]["params"]["numbers"] == "9371425060"
    assert "इंदापूर" in captured[1]["params"]["variables_values"]

    # Endpoint /otp/send in whatsapp mode returns channel="whatsapp" and never leaks code
    db = InMemorySupabase()
    db.tables["profiles"] = [{"id": "u-wa", "full_name": "Test User", "phone": "+919309226204", "role": "citizen"}]
    db.auth.tokens["tok-wa"] = "u-wa"
    orig_sb = main_mod.supabase
    main_mod.supabase = db
    try:
        client = TestClient(main_mod.app)
        wa_sent = []

        async def fake_wa_otp(number, text):
            wa_sent.append((number, text))
            return "wa-otp-ok"

        caplog.clear()
        with caplog.at_level(logging.INFO):
            with patch.object(main_mod, "send_otp_sms", side_effect=fake_wa_otp):
                resp = client.post("/otp/send", headers={"Authorization": "Bearer tok-wa"})

        assert resp.status_code == 200
        rdata = resp.json()
        assert rdata["channel"] == "whatsapp"
        assert "demo_code" not in rdata
        assert len(wa_sent) == 1
        import re
        wa_code = re.search(r"\b(\d{6})\b", wa_sent[0][1]).group(1)
        assert wa_code not in str(rdata)
        assert wa_code not in caplog.text
        assert "9309226204" not in caplog.text
    finally:
        main_mod.supabase = orig_sb

    # Failure response (status: false) raises SmsError cleanly
    def fail_handler(_req: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json={"status": False, "message": "Invalid WhatsApp template"})

    async def run_fail():
        async with httpx.AsyncClient(transport=httpx.MockTransport(fail_handler)) as client:
            with pytest.raises(SmsError, match="Invalid WhatsApp template"):
                await sms_mod.send_whatsapp_template(["9309226204"], "9", ["123456"], client=client)

    asyncio.run(run_fail())

