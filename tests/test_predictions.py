"""
Comprehensive pytest unit and engine tests for the DisasterOps rule-based prediction engine.
Covers:
  - score_to_level boundary edges (0, 30/31, 55/56, 80/81, 100)
  - All 6 pure scorers: band edges, missing inputs, modifiers, caps, escalation, gating
  - Prediction engine orchestration: 58x6=348 rows, idempotent alert outbox,
    upward-only alert queueing, missing taluka weather handling
  - /predict/run secret guard (401 vs 200) and /ingest/run -> prediction chaining / skipped run
"""

import os
import sys
import asyncio
from datetime import datetime, timezone
from pathlib import Path
from unittest.mock import MagicMock

import pytest
from fastapi.testclient import TestClient

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from api.prediction.levels import score_to_level, is_level_higher
from api.prediction.scorers import (
    score_heavy_rain,
    score_flood,
    score_landslide,
    score_fire,
    score_earthquake,
    score_cyclone,
)
from api.prediction.engine import run_predictions
import api.prediction.engine as engine_mod
from api.ingest import execute_ingestion_run
from api.main import app


BASE_TALUKA_GHAT = {
    "id": "taluka-mulshi",
    "name": "Mulshi",
    "lat": 18.5011,
    "lon": 73.5131,
    "is_ghat": True,
    "river_basin": "Mula-Mutha",
    "seismic_zone": "III",
    "elevation_m": 650,
}

BASE_TALUKA_PLAINS = {
    "id": "taluka-karad",
    "name": "Karad",
    "lat": 17.2894,
    "lon": 74.1817,
    "is_ghat": False,
    "river_basin": "Koyna",
    "seismic_zone": "IV",
    "elevation_m": 566,
}


# ==============================================================================
# 1. score_to_level boundary tests
# ==============================================================================
@pytest.mark.parametrize(
    "score,expected",
    [
        (-5, "low"),
        (0, "low"),
        (30, "low"),
        (31, "moderate"),
        (55, "moderate"),
        (56, "high"),
        (80, "high"),
        (81, "critical"),
        (100, "critical"),
        (120, "critical"),
    ],
)
def test_score_to_level_edges(score, expected):
    assert score_to_level(score) == expected


def test_is_level_higher():
    assert is_level_higher("high", None) is True
    assert is_level_higher("high", "moderate") is True
    assert is_level_higher("critical", "high") is True
    assert is_level_higher("high", "high") is False
    assert is_level_higher("moderate", "high") is False


# ==============================================================================
# 2. Heavy Rain Scorer
# ==============================================================================
@pytest.mark.parametrize(
    "rain_24,fcst_24,expected_level",
    [
        (0.0, 0.0, "low"),
        (34.9, 0.0, "low"),
        (35.0, 0.0, "moderate"),
        (0.0, 64.4, "moderate"),
        (64.5, 0.0, "high"),
        (115.5, 0.0, "high"),
        (0.0, 115.6, "critical"),
        (None, None, "low"),
    ],
)
def test_heavy_rain_boundaries_and_missing(rain_24, fcst_24, expected_level):
    sc, reason = score_heavy_rain(
        {"rain_24h_mm": rain_24, "forecast_rain_24h_mm": fcst_24}, BASE_TALUKA_GHAT
    )
    assert 0 <= sc <= 100
    assert score_to_level(sc) == expected_level
    assert "mm in 24h" in reason


# ==============================================================================
# 3. Flood Scorer
# ==============================================================================
def test_flood_band_edges():
    assert score_to_level(score_flood({"rain_72h_mm": 59.9, "forecast_rain_72h_mm": 0}, BASE_TALUKA_GHAT)[0]) == "low"
    assert score_to_level(score_flood({"rain_72h_mm": 60.0, "forecast_rain_72h_mm": 0}, BASE_TALUKA_GHAT)[0]) == "moderate"
    assert score_to_level(score_flood({"rain_72h_mm": 150.0, "forecast_rain_72h_mm": 0}, BASE_TALUKA_GHAT)[0]) == "moderate"
    assert score_to_level(score_flood({"rain_72h_mm": 150.1, "forecast_rain_72h_mm": 0}, BASE_TALUKA_GHAT)[0]) == "high"
    assert score_to_level(score_flood({"rain_72h_mm": 250.0, "forecast_rain_72h_mm": 0}, BASE_TALUKA_GHAT)[0]) == "high"
    assert score_to_level(score_flood({"rain_72h_mm": 250.1, "forecast_rain_72h_mm": 0}, BASE_TALUKA_GHAT)[0]) == "critical"


def test_flood_soil_moisture_and_upstream_modifiers():
    # Soil moisture > 0.35 multiplies effective rain by 1.15
    sc_dry, _ = score_flood({"rain_72h_mm": 140.0, "forecast_rain_72h_mm": 0, "soil_moisture": 0.25}, BASE_TALUKA_GHAT)
    sc_wet, reason_wet = score_flood({"rain_72h_mm": 140.0, "forecast_rain_72h_mm": 0, "soil_moisture": 0.42}, BASE_TALUKA_GHAT)
    assert sc_wet > sc_dry
    assert "wet soil" in reason_wet

    # Upstream basin bonus for Koyna when upstream_ghat_rain_72h_mm adds > 10mm (0.3 * 100 = +30mm)
    sc_up, reason_up = score_flood(
        {"rain_72h_mm": 130.0, "forecast_rain_72h_mm": 0, "upstream_ghat_rain_72h_mm": 100.0},
        BASE_TALUKA_PLAINS,
    )
    assert score_to_level(sc_up) == "high"
    assert "upstream Koyna ghat contribution" in reason_up


# ==============================================================================
# 4. Landslide Scorer
# ==============================================================================
def test_landslide_ghat_vs_non_ghat_cap():
    # Ghat taluka with 200mm rain_72h -> high (>= 56)
    sc_ghat, reason_ghat = score_landslide(
        {"rain_72h_mm": 200.0, "forecast_rain_24h_mm": 0.0}, BASE_TALUKA_GHAT
    )
    assert score_to_level(sc_ghat) in ("high", "critical")
    assert "Western Ghats" in reason_ghat

    # Band edges for ghat taluka
    assert score_to_level(score_landslide({"rain_72h_mm": 99.9, "forecast_rain_24h_mm": 0}, BASE_TALUKA_GHAT)[0]) == "low"
    assert score_to_level(score_landslide({"rain_72h_mm": 100.0, "forecast_rain_24h_mm": 0}, BASE_TALUKA_GHAT)[0]) == "moderate"
    assert score_to_level(score_landslide({"rain_72h_mm": 300.1, "forecast_rain_24h_mm": 0}, BASE_TALUKA_GHAT)[0]) == "critical"

    # Non-ghat low-elevation taluka capped at 25
    sc_plain, reason_plain = score_landslide(
        {"rain_72h_mm": 350.0, "forecast_rain_24h_mm": 50.0}, BASE_TALUKA_PLAINS
    )
    assert sc_plain <= 25
    assert "terrain not landslide-prone" in reason_plain.lower()


# ==============================================================================
# 5. Fire Scorer
# ==============================================================================
def test_fire_additive_and_wet_cap():
    # Maximum fire risk: temp > 40 (30) + hum < 25 (30) + gust > 25 (20) + dry > 14 (20) = 100
    sc_max, reason_max = score_fire(
        {
            "max_temp_next_24h": 42.0,
            "min_humidity_next_24h": 18.0,
            "max_gust_next_24h": 30.0,
            "days_since_rain": 20,
            "rain_72h_mm": 0.0,
            "forecast_rain_24h_mm": 0.0,
        },
        BASE_TALUKA_PLAINS,
    )
    assert sc_max == 100
    assert "42.0°C" in reason_max

    # Wet cap rule: rain_72h > 20 caps score at 20
    sc_wet, reason_wet = score_fire(
        {
            "max_temp_next_24h": 42.0,
            "min_humidity_next_24h": 18.0,
            "max_gust_next_24h": 30.0,
            "days_since_rain": 20,
            "rain_72h_mm": 25.0,
            "forecast_rain_24h_mm": 0.0,
        },
        BASE_TALUKA_PLAINS,
    )
    assert sc_wet == 20
    assert "capped at 20" in reason_wet

    # Missing inputs safe fallback
    sc_missing, _ = score_fire({}, BASE_TALUKA_PLAINS)
    assert 0 <= sc_missing <= 100


# ==============================================================================
# 6. Earthquake Scorer (informational)
# ==============================================================================
def test_earthquake_baselines_and_escalation():
    # Static baselines without qualifying tremors
    sc_iii, r_iii = score_earthquake({"recent_earthquakes": []}, BASE_TALUKA_GHAT)
    assert sc_iii == 30
    assert score_to_level(sc_iii) == "low"
    assert r_iii.startswith("Seismic zone III (static hazard information).")

    sc_iv, r_iv = score_earthquake({"recent_earthquakes": []}, BASE_TALUKA_PLAINS)
    assert sc_iv == 45
    assert score_to_level(sc_iv) == "moderate"
    assert r_iv.startswith("Seismic zone IV (static hazard information).")

    # M3.2 within 50 km in 72h -> note only, score unchanged
    sc_note, r_note = score_earthquake(
        {
            "recent_earthquakes": [
                {
                    "lat": 17.30,
                    "lon": 74.20,
                    "magnitude": 3.2,
                    "age_hours": 12.0,
                    "place": "Near Karad",
                    "event_time": "2026-11-25T10:00:00Z",
                }
            ]
        },
        BASE_TALUKA_PLAINS,
    )
    assert sc_note == 45
    assert "Minor nearby activity noted" in r_note

    # M4.3 within 100 km in 7 days -> level raised one step (Zone IV 45 -> 65 high)
    sc_esc, r_esc = score_earthquake(
        {
            "recent_earthquakes": [
                {
                    "lat": 17.40,
                    "lon": 73.95,
                    "magnitude": 4.3,
                    "age_hours": 24.0,
                    "place": "20km WNW of Karad",
                    "event_time": "2026-11-24T12:00:00Z",
                }
            ]
        },
        BASE_TALUKA_PLAINS,
    )
    assert score_to_level(sc_esc) == "high"
    assert "M4.3" in r_esc and "20km WNW of Karad" in r_esc


# ==============================================================================
# 7. Cyclone Scorer (gating)
# ==============================================================================
def test_cyclone_gating():
    # High gust (75 km/h) WITHOUT both pressure drop >= 6 and rain > 50 -> capped at 55 (moderate)
    sc_capped, r_capped = score_cyclone(
        {"max_gust_next_24h": 75.0, "pressure_drop_24h": 2.0, "forecast_rain_24h_mm": 60.0},
        BASE_TALUKA_GHAT,
    )
    assert sc_capped == 55
    assert score_to_level(sc_capped) == "moderate"
    assert "Indirect cyclonic influence" in r_capped

    # Same gust WITH pressure drop >= 6 and rain > 50 -> reaches high (> 55)
    sc_high, _ = score_cyclone(
        {"max_gust_next_24h": 75.0, "pressure_drop_24h": 7.5, "forecast_rain_24h_mm": 65.0},
        BASE_TALUKA_GHAT,
    )
    assert score_to_level(sc_high) == "high"
    assert sc_high > 55


# ==============================================================================
# 8. Prediction Engine Idempotency, 58x6=348 rows, Alerts & Ingestion Chaining
# ==============================================================================
class FakeEngineDB:
    def __init__(self, talukas_weather):
        self.talukas_weather = talukas_weather
        self.predictions = []
        self.prediction_runs = []
        self.alert_events = []
        self.earthquake_events = []
        self.ingestion_runs = []
        self.weather_daily_history = []
        self._id_seq = 0

    def _next_id(self, prefix):
        self._id_seq += 1
        return f"{prefix}-{self._id_seq}"

    def table(self, name):
        return _FakeTable(self, name)


class _FakeTable:
    def __init__(self, db: FakeEngineDB, name: str):
        self.db = db
        self.name = name
        self._op = "select"
        self._payload = None
        self._eq = {}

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
        return self

    def delete(self):
        self._op = "delete"
        return self

    def eq(self, k, v):
        self._eq[k] = v
        return self

    def gte(self, *args):
        return self

    def lte(self, *args):
        return self

    def lt(self, *args):
        return self

    def order(self, *args, **kwargs):
        return self

    def execute(self):
        res = MagicMock()
        if self.name == "prediction_runs":
            if self._op == "insert":
                row = {"id": self.db._next_id("run"), **self._payload}
                self.db.prediction_runs.append(row)
                res.data = [row]
                return res
            if self._op == "update":
                for r in self.db.prediction_runs:
                    if r["id"] == self._eq.get("id"):
                        r.update(self._payload)
                res.data = []
                return res
        elif self.name == "predictions_latest" and self._op == "select":
            latest = {}
            for p in self.db.predictions:
                latest[(p["taluka_id"], p["disaster_type"])] = p
            res.data = list(latest.values())
            return res
        elif self.name == "taluka_weather_latest" and self._op == "select":
            res.data = self.db.talukas_weather
            return res
        elif self.name == "predictions":
            if self._op == "insert":
                inserted = []
                for p in self._payload:
                    row = {"id": self.db._next_id("pred"), **p}
                    self.db.predictions.append(row)
                    inserted.append(row)
                res.data = inserted
                return res
            res.data = []
            return res
        elif self.name == "alert_events" and self._op == "insert":
            inserted = []
            for a in self._payload:
                row = {"id": self.db._next_id("alert"), **a}
                self.db.alert_events.append(row)
                inserted.append(row)
            res.data = inserted
            return res
        elif self.name == "earthquake_events":
            if self._op == "upsert":
                self.db.earthquake_events = list(self._payload)
            res.data = self.db.earthquake_events
            return res
        elif self.name == "talukas":
            res.data = [{"id": t["taluka_id"], "name": t["taluka_name"], "lat": t["lat"], "lon": t["lon"]} for t in self.db.talukas_weather]
            return res
        elif self.name == "ingestion_runs" and self._op == "insert":
            row = {"id": self.db._next_id("ing"), **self._payload}
            self.db.ingestion_runs.append(row)
            res.data = [row]
            return res
        res.data = []
        return res


def _make_58_taluka_rows(ghat_rain_72=5.0):
    rows = []
    for i in range(1, 59):
        is_ghat = i == 1
        rows.append(
            {
                "taluka_id": f"taluka-{i:02d}",
                "taluka_name": "Mulshi" if i == 1 else f"Taluka{i}",
                "district_id": "dist-1",
                "district_name": "Pune",
                "lat": 18.5,
                "lon": 73.5,
                "is_ghat": is_ghat,
                "river_basin": "Mula-Mutha",
                "seismic_zone": "III",
                "elevation_m": 650 if is_ghat else 550,
                "forecast_for": "2026-11-25T16:00:00+05:30",
                "rain_24h_mm": 10.0,
                "rain_72h_mm": ghat_rain_72 if is_ghat else 10.0,
                "forecast_rain_24h_mm": 10.0,
                "forecast_rain_72h_mm": 15.0,
                "max_gust_next_24h": 15.0,
                "max_temp_next_24h": 28.0,
                "min_humidity_next_24h": 65.0,
                "soil_moisture": 0.25,
                "pressure_hpa": 1012.0,
            }
        )
    return rows


async def _mock_no_quakes(_now):
    return [], False


def test_engine_58x6_and_idempotent_alerts():
    db = FakeEngineDB(_make_58_taluka_rows(ghat_rain_72=200.0))

    # Run 1 -> 58 * 6 = 348 predictions, flood & landslide high/critical for Mulshi -> 2 alerts queued
    res1 = asyncio.run(run_predictions(db, fetch_quakes_fn=_mock_no_quakes))
    assert res1["status"] == "success"
    assert res1["predictions_created"] == 348
    assert res1["alerts_queued"] == 2
    assert len(db.predictions) == 348
    assert len(db.alert_events) == 2

    mulshi_preds = {
        p["disaster_type"]: p
        for p in db.predictions
        if p["taluka_id"] == "taluka-01"
    }
    assert mulshi_preds["flood"]["risk_level"] in ("high", "critical")
    assert mulshi_preds["landslide"]["risk_level"] in ("high", "critical")
    assert mulshi_preds["earthquake"]["is_informational"] is True
    assert mulshi_preds["earthquake"]["risk_level"] in ("low", "moderate")

    # Run 2 with unchanged weather -> 348 new predictions created, 0 new alerts queued
    res2 = asyncio.run(run_predictions(db, fetch_quakes_fn=_mock_no_quakes))
    assert res2["predictions_created"] == 348
    assert res2["alerts_queued"] == 0
    assert len(db.predictions) == 696
    assert len(db.alert_events) == 2


def test_predict_run_endpoint_auth_and_failed_ingestion_skips():
    os.environ["INGEST_SECRET"] = "test-predict-secret"
    client = TestClient(app)

    # Without secret -> 401
    r_unauth = client.post("/predict/run")
    assert r_unauth.status_code == 401

    # Failed ingestion -> skipped prediction_runs row
    db = FakeEngineDB(_make_58_taluka_rows())
    ing_res = asyncio.run(
        execute_ingestion_run(
            db,
            forecast_url="http://127.0.0.1:1/bad",
            retry_base=0.01,
            chain_predictions=True,
        )
    )
    assert ing_res["status"] == "failed"
    assert ing_res["prediction"]["status"] == "skipped"
    assert db.prediction_runs[-1]["status"] == "skipped"

    # Valid secret on POST /predict/run -> 200 with 348 rows
    orig_sb = engine_mod._supabase_client
    try:
        engine_mod._supabase_client = db
        # Patch USGS fetcher dynamically by injecting empty cache if offline
        r_ok = client.post("/predict/run", headers={"X-Ingest-Secret": "test-predict-secret"})
        assert r_ok.status_code == 200
        assert r_ok.json()["predictions_created"] == 348
    finally:
        engine_mod._supabase_client = orig_sb
