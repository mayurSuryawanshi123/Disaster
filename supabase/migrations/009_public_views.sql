-- ==============================================================================
-- DisasterOps Public Portal Views, Guest SOS Schema & Strict Anon Grants
-- File: supabase/migrations/009_public_views.sql
-- Depends on: 001_auth.sql .. 008_alerts.sql
-- Security model:
--   * Base tables retain their existing strict RLS (zero loosening for anon).
--   * Read-only VIEWS expose only non-PII, sanitized fields and grant SELECT
--     strictly to anon (and authenticated).
--   * Guest SOS columns/rows and sos_rate_events are never readable by anon
--     or citizens.
-- ==============================================================================

-- 1. Optional public contact opt-in on shelters (default false = contact hidden)
ALTER TABLE public.shelters
    ADD COLUMN IF NOT EXISTS show_public_contact BOOLEAN NOT NULL DEFAULT false;

-- 2. Extend incidents for Guest SOS (nullable reporter_id, private phone, category)
ALTER TABLE public.incidents
    ALTER COLUMN reporter_id DROP NOT NULL;

ALTER TABLE public.incidents
    ADD COLUMN IF NOT EXISTS is_guest BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS guest_category TEXT
        CHECK (
            guest_category IS NULL
            OR guest_category IN ('flood', 'landslide', 'fire', 'medical', 'trapped_person', 'other')
        ),
    ADD COLUMN IF NOT EXISTS guest_contact_phone TEXT;

CREATE INDEX IF NOT EXISTS idx_incidents_is_guest_created
    ON public.incidents (is_guest, created_at DESC);

-- Restrict guest rows (and guest_contact_phone) exclusively to authority and admin
DROP POLICY IF EXISTS "Incidents viewable by reporter or responders" ON public.incidents;
CREATE POLICY "Incidents viewable by reporter or responders"
    ON public.incidents FOR SELECT
    TO authenticated
    USING (
        (reporter_id IS NOT NULL AND reporter_id = auth.uid())
        OR (is_guest = false AND public.get_my_role() = 'volunteer')
        OR public.get_my_role() IN ('authority', 'admin')
    );

-- 3. Salted IP-hash rate-limit log for Guest SOS (service role only)
CREATE TABLE IF NOT EXISTS public.sos_rate_events (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    ip_hash TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_sos_rate_events_ip_created
    ON public.sos_rate_events (ip_hash, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_sos_rate_events_created
    ON public.sos_rate_events (created_at DESC);

ALTER TABLE public.sos_rate_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.sos_rate_events FROM anon, authenticated;

-- 4. Public Read-Only Views (safe subsets only, zero PII, zero internal inputs)

-- 4a. Latest non-simulated prediction per (taluka_id, disaster_type)
CREATE OR REPLACE VIEW public.public_risk_latest AS
SELECT DISTINCT ON (p.taluka_id, p.disaster_type)
    p.taluka_id,
    t.name AS taluka_name,
    COALESCE(t.name_mr, t.name) AS taluka_name_mr,
    t.district_id,
    d.name AS district_name,
    COALESCE(d.name_mr, d.name) AS district_name_mr,
    t.lat,
    t.lon,
    p.disaster_type,
    p.risk_level,
    p.risk_score,
    p.reason,
    p.is_informational,
    p.created_at,
    p.valid_until
FROM public.predictions p
JOIN public.talukas t ON t.id = p.taluka_id
JOIN public.districts d ON d.id = t.district_id
WHERE COALESCE((p.inputs->>'simulated')::boolean, false) = false
ORDER BY p.taluka_id, p.disaster_type, p.created_at DESC;

-- 4b. Active & recent (last 7 days) non-simulated, non-cancelled alerts (no created_by, no custom_note)
CREATE OR REPLACE VIEW public.public_alerts_active AS
SELECT
    a.id,
    a.disaster_type,
    a.hazards,
    a.level,
    a.taluka_ids,
    COALESCE(
        (SELECT array_agg(t.name ORDER BY t.name) FROM public.talukas t WHERE t.id = ANY(a.taluka_ids)),
        '{}'::text[]
    ) AS taluka_names,
    COALESCE(
        (SELECT array_agg(COALESCE(t.name_mr, t.name) ORDER BY t.name) FROM public.talukas t WHERE t.id = ANY(a.taluka_ids)),
        '{}'::text[]
    ) AS taluka_names_mr,
    a.valid_until,
    a.created_at,
    a.status
FROM public.alerts a
WHERE a.status = 'sent'
  AND a.is_simulated = false
  AND (
      a.valid_until > now()
      OR a.created_at >= (now() - INTERVAL '7 days')
  );

-- 4c. Active shelters (contact_phone omitted unless show_public_contact = true; no contact_name)
CREATE OR REPLACE VIEW public.public_shelters AS
SELECT
    s.id,
    s.name,
    s.taluka_id,
    t.name AS taluka_name,
    COALESCE(t.name_mr, t.name) AS taluka_name_mr,
    t.district_id,
    d.name AS district_name,
    COALESCE(d.name_mr, d.name) AS district_name_mr,
    s.address,
    s.lat,
    s.lon,
    s.capacity,
    s.current_occupancy,
    s.status,
    s.has_food,
    s.has_water,
    s.has_medical,
    CASE WHEN s.show_public_contact THEN s.contact_phone ELSE NULL END AS contact_phone,
    s.updated_at
FROM public.shelters s
JOIN public.talukas t ON t.id = s.taluka_id
JOIN public.districts d ON d.id = t.district_id
WHERE s.is_active = true;

-- 4d. Verified/in-progress non-guest incidents with coarse 2-decimal coordinates only
--     (never reported/unverified, never guest SOS, no title, no description, no reporter_id, no photo_url)
CREATE OR REPLACE VIEW public.public_incidents_verified AS
SELECT
    i.id,
    i.type,
    i.severity,
    i.taluka_id,
    t.name AS taluka_name,
    COALESCE(t.name_mr, t.name) AS taluka_name_mr,
    t.district_id,
    d.name AS district_name,
    COALESCE(d.name_mr, d.name) AS district_name_mr,
    i.status,
    i.created_at,
    ROUND(i.lat::numeric, 2)::double precision AS lat,
    ROUND(i.lon::numeric, 2)::double precision AS lon
FROM public.incidents i
JOIN public.talukas t ON t.id = i.taluka_id
JOIN public.districts d ON d.id = t.district_id
WHERE i.status IN ('verified', 'in_progress')
  AND i.is_guest = false;

-- 4e. Latest weather & 24-72h forecast per taluka (sourced from existing taluka_weather_latest view)
CREATE OR REPLACE VIEW public.public_weather_latest AS
SELECT
    w.taluka_id,
    w.taluka_name,
    COALESCE(t.name_mr, w.taluka_name) AS taluka_name_mr,
    w.district_id,
    w.district_name,
    COALESCE(d.name_mr, w.district_name) AS district_name_mr,
    w.lat,
    w.lon,
    w.temp_c,
    w.humidity,
    w.wind_kmh,
    w.wind_gust_kmh,
    w.rain_24h_mm,
    w.rain_72h_mm,
    w.forecast_rain_24h_mm,
    w.forecast_rain_72h_mm,
    w.fetched_at AS updated_at
FROM public.taluka_weather_latest w
JOIN public.talukas t ON t.id = w.taluka_id
JOIN public.districts d ON d.id = w.district_id;

-- 4f. Public pipeline freshness timestamps only (no error strings or internal stats)
CREATE OR REPLACE VIEW public.public_status AS
SELECT
    (
        SELECT COALESCE(finished_at, started_at)
        FROM public.prediction_runs
        WHERE status IN ('success', 'partial')
        ORDER BY started_at DESC
        LIMIT 1
    ) AS last_prediction_at,
    (
        SELECT COALESCE(finished_at, started_at)
        FROM public.ingestion_runs
        WHERE status IN ('success', 'partial')
        ORDER BY started_at DESC
        LIMIT 1
    ) AS last_ingestion_at;

-- 5. Grant SELECT strictly on the 6 public views to anon and authenticated (no writes)
REVOKE ALL ON public.public_risk_latest FROM anon, authenticated;
REVOKE ALL ON public.public_alerts_active FROM anon, authenticated;
REVOKE ALL ON public.public_shelters FROM anon, authenticated;
REVOKE ALL ON public.public_incidents_verified FROM anon, authenticated;
REVOKE ALL ON public.public_weather_latest FROM anon, authenticated;
REVOKE ALL ON public.public_status FROM anon, authenticated;

GRANT SELECT ON public.public_risk_latest TO anon, authenticated;
GRANT SELECT ON public.public_alerts_active TO anon, authenticated;
GRANT SELECT ON public.public_shelters TO anon, authenticated;
GRANT SELECT ON public.public_incidents_verified TO anon, authenticated;
GRANT SELECT ON public.public_weather_latest TO anon, authenticated;
GRANT SELECT ON public.public_status TO anon, authenticated;
