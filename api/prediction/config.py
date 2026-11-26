"""
Central configuration for the DisasterOps rule-based prediction engine.
All thresholds, weights, band bounds, and constants live here — zero magic numbers in logic.
"""

MODEL_VERSION = "rules-v1"
PREDICTION_VALID_HOURS = 6
PREDICTION_HORIZON_HOURS = 24
PREDICTION_RETENTION_DAYS = 180

DISASTER_CATEGORIES = (
    "heavy_rain",
    "flood",
    "landslide",
    "fire",
    "earthquake",
    "cyclone",
)

# Risk level score boundaries (inclusive)
LEVEL_LOW_MAX = 30
LEVEL_MODERATE_MAX = 55
LEVEL_HIGH_MAX = 80
LEVEL_CRITICAL_MAX = 100

LEVEL_ORDER = {
    "low": 0,
    "moderate": 1,
    "high": 2,
    "critical": 3,
}

ALERT_ELIGIBLE_LEVELS = ("high", "critical")

# ---------------------------------------------------------------------------
# 1. Heavy Rainfall (IMD-inspired 24h classes, mm)
# Tuple format: (in_min, in_max, out_min, out_max, lower_inclusive, upper_inclusive)
# ---------------------------------------------------------------------------
HEAVY_RAIN_BANDS = [
    (0.0, 35.0, 0, 30),
    (35.0, 64.4, 31, 55),
    (64.5, 115.5, 56, 80),
    (115.5, 250.0, 81, 100),
]
HEAVY_RAIN_LOW_MAX = 35.0
HEAVY_RAIN_MOD_MAX = 64.4
HEAVY_RAIN_HIGH_MIN = 64.5
HEAVY_RAIN_HIGH_MAX = 115.5
HEAVY_RAIN_CRIT_CEIL = 250.0

# ---------------------------------------------------------------------------
# 2. Flood
# ---------------------------------------------------------------------------
FLOOD_FORECAST_WEIGHT = 0.8
FLOOD_SOIL_MOISTURE_THRESHOLD = 0.35
FLOOD_SOIL_MOISTURE_MULTIPLIER = 1.15
FLOOD_UPSTREAM_BASINS = ("Krishna", "Koyna", "Panchganga", "Warna")
FLOOD_UPSTREAM_WEIGHT = 0.3
FLOOD_UPSTREAM_REASON_MIN_MM = 10.0

FLOOD_LOW_MAX = 60.0
FLOOD_MOD_MAX = 150.0
FLOOD_HIGH_MAX = 250.0
FLOOD_CRIT_CEIL = 450.0

# ---------------------------------------------------------------------------
# 3. Landslide
# ---------------------------------------------------------------------------
LANDSLIDE_MIN_ELEVATION_M = 700
LANDSLIDE_FORECAST_24H_WEIGHT = 1.5
LANDSLIDE_NON_PRONE_SCORE_CAP = 25

LANDSLIDE_LOW_MAX = 100.0
LANDSLIDE_MOD_MAX = 200.0
LANDSLIDE_HIGH_MAX = 300.0
LANDSLIDE_CRIT_CEIL = 500.0

# ---------------------------------------------------------------------------
# 4. Fire (additive 0-100)
# ---------------------------------------------------------------------------
FIRE_TEMP_THRESHOLDS = [
    (40.0, 30, True),   # > 40 -> 30
    (35.0, 20, False),  # 35-40 -> 20
    (30.0, 10, False),  # 30-35 -> 10
]
FIRE_HUMIDITY_LOW_1 = 25.0   # < 25 -> 30
FIRE_HUMIDITY_LOW_2 = 40.0   # 25-40 -> 20
FIRE_HUMIDITY_LOW_3 = 60.0   # 40-60 -> 10
FIRE_HUMIDITY_POINTS = (30, 20, 10, 0)

FIRE_GUST_LOW = 15.0         # < 15 -> 0
FIRE_GUST_HIGH = 25.0        # 15-25 -> 10, > 25 -> 20
FIRE_GUST_POINTS = (0, 10, 20)

FIRE_RAIN_DAY_THRESHOLD_MM = 2.0
FIRE_DRY_DAYS_1 = 3          # < 3 -> 0
FIRE_DRY_DAYS_2 = 7          # 3-7 -> 5
FIRE_DRY_DAYS_3 = 14         # 7-14 -> 10, > 14 -> 20
FIRE_DRY_DAYS_POINTS = (0, 5, 10, 20)
FIRE_DEFAULT_DRY_DAYS = 7

FIRE_WET_RAIN_72H_CAP_MM = 20.0
FIRE_WET_FORECAST_24H_CAP_MM = 10.0
FIRE_WET_SCORE_CAP = 20

# ---------------------------------------------------------------------------
# 5. Earthquake (informational only)
# ---------------------------------------------------------------------------
EARTHQUAKE_BASE_SCORES = {
    "III": 30,
    "IV": 45,
}
EARTHQUAKE_ESCALATED_SCORES = {
    "III": 45,  # low -> moderate
    "IV": 65,   # moderate -> high
}
EARTHQUAKE_USGS_URL = "https://earthquake.usgs.gov/fdsnws/event/1/query"
EARTHQUAKE_BBOX = {
    "minlatitude": 15.0,
    "maxlatitude": 20.0,
    "minlongitude": 72.0,
    "maxlongitude": 76.5,
}
EARTHQUAKE_LOOKBACK_DAYS = 7
EARTHQUAKE_MIN_MAGNITUDE = 2.5

EARTHQUAKE_ESCALATE_MAG = 4.0
EARTHQUAKE_ESCALATE_RADIUS_KM = 100.0
EARTHQUAKE_ESCALATE_HOURS = 168  # 7 days

EARTHQUAKE_NOTE_MAG = 3.0
EARTHQUAKE_NOTE_RADIUS_KM = 50.0
EARTHQUAKE_NOTE_HOURS = 72

# ---------------------------------------------------------------------------
# 6. Cyclone (indirect inland wind & rain influence)
# ---------------------------------------------------------------------------
CYCLONE_GUST_LOW_MAX = 40.0
CYCLONE_GUST_MOD_MAX = 60.0
CYCLONE_GUST_HIGH_MAX = 80.0
CYCLONE_GUST_CRIT_CEIL = 130.0

CYCLONE_MIN_PRESSURE_DROP_HPA = 6.0
CYCLONE_MIN_FORECAST_RAIN_24H_MM = 50.0
CYCLONE_GATED_SCORE_CAP = 55
