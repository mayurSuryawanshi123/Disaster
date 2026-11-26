-- ==============================================================================
-- DisasterOps Rule-Based Prediction Engine Schema Migration
-- File: supabase/migrations/005_predictions.sql
-- ==============================================================================

-- 1. Prediction runs tracking table
CREATE TABLE IF NOT EXISTS public.prediction_runs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    finished_at TIMESTAMPTZ,
    status TEXT NOT NULL CHECK (status IN ('success', 'partial', 'failed', 'skipped')),
    predictions_created INT NOT NULL DEFAULT 0,
    alerts_queued INT NOT NULL DEFAULT 0,
    error TEXT
);

CREATE INDEX IF NOT EXISTS idx_prediction_runs_started_at
    ON public.prediction_runs (started_at DESC);

ALTER TABLE public.prediction_runs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Prediction runs readable by authority and admin" ON public.prediction_runs;
CREATE POLICY "Prediction runs readable by authority and admin"
    ON public.prediction_runs FOR SELECT
    TO authenticated
    USING (public.get_my_role() IN ('authority', 'admin'));

-- 2. Extend predictions table
ALTER TABLE public.predictions
    ADD COLUMN IF NOT EXISTS is_informational BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS inputs JSONB,
    ADD COLUMN IF NOT EXISTS horizon_hours INT NOT NULL DEFAULT 24,
    ADD COLUMN IF NOT EXISTS run_id UUID REFERENCES public.prediction_runs(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_predictions_taluka_type_created
    ON public.predictions (taluka_id, disaster_type, created_at DESC);

-- 3. Earthquake events table (USGS GeoJSON feed cache)
CREATE TABLE IF NOT EXISTS public.earthquake_events (
    usgs_id TEXT PRIMARY KEY,
    event_time TIMESTAMPTZ NOT NULL,
    magnitude NUMERIC NOT NULL,
    depth_km NUMERIC,
    lat DOUBLE PRECISION NOT NULL,
    lon DOUBLE PRECISION NOT NULL,
    place TEXT,
    fetched_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_earthquake_events_time
    ON public.earthquake_events (event_time DESC);

ALTER TABLE public.earthquake_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Earthquake events readable by authenticated" ON public.earthquake_events;
CREATE POLICY "Earthquake events readable by authenticated"
    ON public.earthquake_events FOR SELECT
    TO authenticated
    USING (true);

-- 4. Alert outbox enum and table (consumed in a later task)
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'alert_status') THEN
        CREATE TYPE alert_status AS ENUM ('pending', 'sent', 'failed', 'skipped');
    END IF;
END$$;

CREATE TABLE IF NOT EXISTS public.alert_events (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    prediction_id UUID NOT NULL REFERENCES public.predictions(id) ON DELETE CASCADE,
    taluka_id UUID NOT NULL REFERENCES public.talukas(id) ON DELETE CASCADE,
    disaster_type disaster_type NOT NULL,
    level risk_level NOT NULL,
    previous_level risk_level,
    status alert_status NOT NULL DEFAULT 'pending',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    processed_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_alert_events_status_created
    ON public.alert_events (status, created_at DESC);

ALTER TABLE public.alert_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Alert events readable by authority and admin" ON public.alert_events;
CREATE POLICY "Alert events readable by authority and admin"
    ON public.alert_events FOR SELECT
    TO authenticated
    USING (public.get_my_role() IN ('authority', 'admin'));

-- 5. View: predictions_latest (newest prediction per taluka_id, disaster_type)
CREATE OR REPLACE VIEW public.predictions_latest
WITH (security_invoker = true) AS
SELECT DISTINCT ON (p.taluka_id, p.disaster_type)
    p.id,
    p.taluka_id,
    t.name AS taluka_name,
    t.district_id,
    d.name AS district_name,
    t.lat,
    t.lon,
    t.is_ghat,
    t.river_basin,
    t.seismic_zone,
    p.disaster_type,
    p.risk_score,
    p.risk_level,
    p.reason,
    p.is_informational,
    p.inputs,
    p.horizon_hours,
    p.run_id,
    p.valid_from,
    p.valid_until,
    p.created_at,
    p.model_version
FROM public.predictions p
JOIN public.talukas t ON t.id = p.taluka_id
JOIN public.districts d ON d.id = t.district_id
ORDER BY p.taluka_id, p.disaster_type, p.created_at DESC;

GRANT SELECT ON public.predictions_latest TO authenticated;
