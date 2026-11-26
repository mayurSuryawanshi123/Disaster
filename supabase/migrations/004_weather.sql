-- ==============================================================================
-- DisasterOps Weather Ingestion Schema Migration
-- File: supabase/migrations/004_weather.sql
-- Adds Open-Meteo hourly upsert constraints, daily history, ingestion tracking,
-- and the taluka_weather_latest summary view.
-- ==============================================================================

-- 1. Update weather_snapshots for idempotent hourly upserts
ALTER TABLE public.weather_snapshots
    ADD COLUMN IF NOT EXISTS precipitation_probability INT,
    ADD COLUMN IF NOT EXISTS is_forecast BOOLEAN NOT NULL DEFAULT false;

-- Remove old fetched_at-based index assumption; rely on (taluka_id, forecast_for)
DROP INDEX IF EXISTS public.idx_weather_snapshots_taluka_fetched;

-- Deduplicate any existing rows before adding unique constraint (safe on fresh DB)
DELETE FROM public.weather_snapshots a
USING public.weather_snapshots b
WHERE a.id < b.id
  AND a.taluka_id = b.taluka_id
  AND a.forecast_for = b.forecast_for;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'uq_weather_snapshots_taluka_forecast'
          AND conrelid = 'public.weather_snapshots'::regclass
    ) THEN
        ALTER TABLE public.weather_snapshots
            ADD CONSTRAINT uq_weather_snapshots_taluka_forecast
            UNIQUE (taluka_id, forecast_for);
    END IF;
END$$;

CREATE INDEX IF NOT EXISTS idx_weather_snapshots_taluka_forecast_desc
    ON public.weather_snapshots (taluka_id, forecast_for DESC);

-- 2. Historical daily weather table (backfilled from Open-Meteo archive)
CREATE TABLE IF NOT EXISTS public.weather_daily_history (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    taluka_id UUID NOT NULL REFERENCES public.talukas(id) ON DELETE CASCADE,
    date DATE NOT NULL,
    rain_sum_mm DOUBLE PRECISION,
    temp_max_c DOUBLE PRECISION,
    temp_min_c DOUBLE PRECISION,
    wind_max_kmh DOUBLE PRECISION,
    humidity_mean DOUBLE PRECISION,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (taluka_id, date)
);

CREATE INDEX IF NOT EXISTS idx_weather_daily_history_taluka_date
    ON public.weather_daily_history (taluka_id, date DESC);

ALTER TABLE public.weather_daily_history ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Weather daily history readable by authenticated" ON public.weather_daily_history;
CREATE POLICY "Weather daily history readable by authenticated"
    ON public.weather_daily_history FOR SELECT
    TO authenticated
    USING (true);

-- 3. Ingestion runs tracking table
CREATE TABLE IF NOT EXISTS public.ingestion_runs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    finished_at TIMESTAMPTZ,
    status TEXT NOT NULL CHECK (status IN ('success', 'partial', 'failed')),
    talukas_ok INT NOT NULL DEFAULT 0,
    talukas_failed INT NOT NULL DEFAULT 0,
    error TEXT
);

CREATE INDEX IF NOT EXISTS idx_ingestion_runs_started_at
    ON public.ingestion_runs (started_at DESC);

ALTER TABLE public.ingestion_runs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Ingestion runs readable by authenticated" ON public.ingestion_runs;
CREATE POLICY "Ingestion runs readable by authenticated"
    ON public.ingestion_runs FOR SELECT
    TO authenticated
    USING (true);

-- 4. SQL view: taluka_weather_latest
-- Uses Asia/Kolkata hour truncation so Open-Meteo IST timestamps align to exact IST hours.
CREATE OR REPLACE VIEW public.taluka_weather_latest
WITH (security_invoker = true) AS
WITH ref AS (
    SELECT (date_trunc('hour', now() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata') AS cur_hour
),
current_row AS (
    SELECT DISTINCT ON (ws.taluka_id)
        ws.taluka_id,
        ws.forecast_for,
        ws.fetched_at,
        ws.temp_c,
        ws.humidity,
        ws.wind_kmh,
        ws.wind_gust_kmh,
        ws.rain_mm,
        ws.precipitation_probability,
        ws.soil_moisture,
        ws.pressure_hpa
    FROM public.weather_snapshots ws
    CROSS JOIN ref
    WHERE ws.forecast_for <= ref.cur_hour
    ORDER BY ws.taluka_id, ws.forecast_for DESC
),
agg AS (
    SELECT
        ws.taluka_id,
        COALESCE(
            SUM(ws.rain_mm) FILTER (
                WHERE ws.forecast_for > ref.cur_hour - INTERVAL '24 hours'
                  AND ws.forecast_for <= ref.cur_hour
            ),
            0
        )::DOUBLE PRECISION AS rain_24h_mm,
        COALESCE(
            SUM(ws.rain_mm) FILTER (
                WHERE ws.forecast_for > ref.cur_hour - INTERVAL '72 hours'
                  AND ws.forecast_for <= ref.cur_hour
            ),
            0
        )::DOUBLE PRECISION AS rain_72h_mm,
        COALESCE(
            SUM(ws.rain_mm) FILTER (
                WHERE ws.forecast_for > ref.cur_hour
                  AND ws.forecast_for <= ref.cur_hour + INTERVAL '24 hours'
            ),
            0
        )::DOUBLE PRECISION AS forecast_rain_24h_mm,
        COALESCE(
            SUM(ws.rain_mm) FILTER (
                WHERE ws.forecast_for > ref.cur_hour
                  AND ws.forecast_for <= ref.cur_hour + INTERVAL '72 hours'
            ),
            0
        )::DOUBLE PRECISION AS forecast_rain_72h_mm,
        MAX(ws.wind_gust_kmh) FILTER (
            WHERE ws.forecast_for > ref.cur_hour
              AND ws.forecast_for <= ref.cur_hour + INTERVAL '24 hours'
        )::DOUBLE PRECISION AS max_gust_next_24h,
        MAX(ws.temp_c) FILTER (
            WHERE ws.forecast_for > ref.cur_hour
              AND ws.forecast_for <= ref.cur_hour + INTERVAL '24 hours'
        )::DOUBLE PRECISION AS max_temp_next_24h,
        MIN(ws.humidity) FILTER (
            WHERE ws.forecast_for > ref.cur_hour
              AND ws.forecast_for <= ref.cur_hour + INTERVAL '24 hours'
        )::DOUBLE PRECISION AS min_humidity_next_24h
    FROM public.weather_snapshots ws
    CROSS JOIN ref
    GROUP BY ws.taluka_id
)
SELECT
    t.id AS taluka_id,
    t.name AS taluka_name,
    t.district_id,
    d.name AS district_name,
    t.lat,
    t.lon,
    t.is_ghat,
    t.river_basin,
    t.seismic_zone,
    t.elevation_m,
    cr.forecast_for,
    cr.fetched_at,
    cr.temp_c,
    cr.humidity,
    cr.wind_kmh,
    cr.wind_gust_kmh,
    cr.rain_mm,
    cr.precipitation_probability,
    cr.soil_moisture,
    cr.pressure_hpa,
    COALESCE(agg.rain_24h_mm, 0)::DOUBLE PRECISION AS rain_24h_mm,
    COALESCE(agg.rain_72h_mm, 0)::DOUBLE PRECISION AS rain_72h_mm,
    COALESCE(agg.forecast_rain_24h_mm, 0)::DOUBLE PRECISION AS forecast_rain_24h_mm,
    COALESCE(agg.forecast_rain_72h_mm, 0)::DOUBLE PRECISION AS forecast_rain_72h_mm,
    agg.max_gust_next_24h,
    agg.max_temp_next_24h,
    agg.min_humidity_next_24h
FROM public.talukas t
JOIN public.districts d ON d.id = t.district_id
LEFT JOIN current_row cr ON cr.taluka_id = t.id
LEFT JOIN agg ON agg.taluka_id = t.id;

GRANT SELECT ON public.taluka_weather_latest TO authenticated;
