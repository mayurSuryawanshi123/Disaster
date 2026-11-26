-- ==============================================================================
-- DisasterOps Core Schema Migration (Pune Division, Maharashtra)
-- File: supabase/migrations/002_core.sql
-- Reuses user_role enum and public.profiles table from 001_auth.sql
-- ==============================================================================

-- 1. Create domain enums
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'disaster_type') THEN
        CREATE TYPE disaster_type AS ENUM (
            'flood',
            'landslide',
            'fire',
            'earthquake',
            'cyclone',
            'heavy_rain',
            'other'
        );
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'severity_level') THEN
        CREATE TYPE severity_level AS ENUM ('low', 'moderate', 'high', 'critical');
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'incident_status') THEN
        CREATE TYPE incident_status AS ENUM (
            'reported',
            'verified',
            'in_progress',
            'resolved',
            'rejected'
        );
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'risk_level') THEN
        CREATE TYPE risk_level AS ENUM ('low', 'moderate', 'high', 'critical');
    END IF;
END$$;

-- 2. Helper function to fetch current user's role without RLS recursion
CREATE OR REPLACE FUNCTION public.get_my_role()
RETURNS user_role
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT role FROM public.profiles WHERE id = auth.uid();
$$;

-- 3. Create tables

-- Districts (Pune Division: Pune, Satara, Sangli, Solapur, Kolhapur)
CREATE TABLE IF NOT EXISTS public.districts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL UNIQUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Talukas (~58 talukas in Pune Division)
CREATE TABLE IF NOT EXISTS public.talukas (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    district_id UUID NOT NULL REFERENCES public.districts(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    lat DOUBLE PRECISION NOT NULL,
    lon DOUBLE PRECISION NOT NULL,
    is_ghat BOOLEAN NOT NULL DEFAULT false,
    river_basin TEXT NOT NULL CHECK (
        river_basin IN (
            'Krishna',
            'Bhima',
            'Koyna',
            'Panchganga',
            'Nira',
            'Warna',
            'Ghod',
            'Mula-Mutha',
            'Other'
        )
    ),
    seismic_zone TEXT NOT NULL CHECK (seismic_zone IN ('III', 'IV')),
    elevation_m INT NOT NULL,
    notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (district_id, name)
);

-- Incidents
CREATE TABLE IF NOT EXISTS public.incidents (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    reporter_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    taluka_id UUID NOT NULL REFERENCES public.talukas(id) ON DELETE RESTRICT,
    type disaster_type NOT NULL,
    severity severity_level NOT NULL,
    title TEXT NOT NULL,
    description TEXT NOT NULL,
    lat DOUBLE PRECISION,
    lon DOUBLE PRECISION,
    photo_url TEXT,
    status incident_status NOT NULL DEFAULT 'reported',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Auto-update updated_at on incidents modification
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    NEW.updated_at = now();
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_incidents_updated_at ON public.incidents;
CREATE TRIGGER trg_incidents_updated_at
    BEFORE UPDATE ON public.incidents
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Incident updates (status transition history & notes)
CREATE TABLE IF NOT EXISTS public.incident_updates (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    incident_id UUID NOT NULL REFERENCES public.incidents(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    old_status incident_status,
    new_status incident_status NOT NULL,
    note TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Weather snapshots (populated by scheduled weather ingestion)
CREATE TABLE IF NOT EXISTS public.weather_snapshots (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    taluka_id UUID NOT NULL REFERENCES public.talukas(id) ON DELETE CASCADE,
    fetched_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    forecast_for TIMESTAMPTZ NOT NULL,
    temp_c DOUBLE PRECISION,
    humidity DOUBLE PRECISION,
    wind_kmh DOUBLE PRECISION,
    wind_gust_kmh DOUBLE PRECISION,
    rain_mm DOUBLE PRECISION,
    rain_24h_mm DOUBLE PRECISION,
    rain_72h_mm DOUBLE PRECISION,
    soil_moisture DOUBLE PRECISION,
    pressure_hpa DOUBLE PRECISION,
    raw JSONB
);

-- Predictions (populated by risk scoring engine)
CREATE TABLE IF NOT EXISTS public.predictions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    taluka_id UUID NOT NULL REFERENCES public.talukas(id) ON DELETE CASCADE,
    disaster_type disaster_type NOT NULL,
    risk_score INT NOT NULL CHECK (risk_score >= 0 AND risk_score <= 100),
    risk_level risk_level NOT NULL,
    reason TEXT,
    valid_from TIMESTAMPTZ NOT NULL,
    valid_until TIMESTAMPTZ NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    model_version TEXT NOT NULL
);

-- Audit logs (written via service role only)
CREATE TABLE IF NOT EXISTS public.audit_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    action TEXT NOT NULL,
    entity TEXT NOT NULL,
    entity_id TEXT NOT NULL,
    details JSONB,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 4. Indexes
CREATE INDEX IF NOT EXISTS idx_incidents_taluka_status_created
    ON public.incidents (taluka_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_incidents_reporter_created
    ON public.incidents (reporter_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_incident_updates_incident_created
    ON public.incident_updates (incident_id, created_at ASC);

CREATE INDEX IF NOT EXISTS idx_predictions_taluka_created
    ON public.predictions (taluka_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_predictions_risk_created
    ON public.predictions (risk_level, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_weather_snapshots_taluka_fetched
    ON public.weather_snapshots (taluka_id, fetched_at DESC);

CREATE INDEX IF NOT EXISTS idx_audit_logs_created
    ON public.audit_logs (created_at DESC);

-- 5. Enable Row Level Security (RLS) on all tables
ALTER TABLE public.districts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.talukas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.incidents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.incident_updates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.weather_snapshots ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.predictions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;

-- 6. RLS Policies

-- districts: readable by all authenticated users; writes only by admin
DROP POLICY IF EXISTS "Districts readable by authenticated" ON public.districts;
CREATE POLICY "Districts readable by authenticated"
    ON public.districts FOR SELECT
    TO authenticated
    USING (true);

DROP POLICY IF EXISTS "Districts writable by admin" ON public.districts;
CREATE POLICY "Districts writable by admin"
    ON public.districts FOR ALL
    TO authenticated
    USING (public.get_my_role() = 'admin')
    WITH CHECK (public.get_my_role() = 'admin');

-- talukas: readable by all authenticated users; writes only by admin
DROP POLICY IF EXISTS "Talukas readable by authenticated" ON public.talukas;
CREATE POLICY "Talukas readable by authenticated"
    ON public.talukas FOR SELECT
    TO authenticated
    USING (true);

DROP POLICY IF EXISTS "Talukas writable by admin" ON public.talukas;
CREATE POLICY "Talukas writable by admin"
    ON public.talukas FOR ALL
    TO authenticated
    USING (public.get_my_role() = 'admin')
    WITH CHECK (public.get_my_role() = 'admin');

-- incidents:
--   INSERT: reporter_id must equal auth.uid()
--   SELECT: citizens see own; volunteer, authority, admin see all
--   UPDATE: only authority and admin can update
DROP POLICY IF EXISTS "Users can insert own incidents" ON public.incidents;
CREATE POLICY "Users can insert own incidents"
    ON public.incidents FOR INSERT
    TO authenticated
    WITH CHECK (reporter_id = auth.uid());

DROP POLICY IF EXISTS "Incidents viewable by reporter or responders" ON public.incidents;
CREATE POLICY "Incidents viewable by reporter or responders"
    ON public.incidents FOR SELECT
    TO authenticated
    USING (
        reporter_id = auth.uid()
        OR public.get_my_role() IN ('volunteer', 'authority', 'admin')
    );

DROP POLICY IF EXISTS "Authority and admin can update incidents" ON public.incidents;
CREATE POLICY "Authority and admin can update incidents"
    ON public.incidents FOR UPDATE
    TO authenticated
    USING (public.get_my_role() IN ('authority', 'admin'))
    WITH CHECK (public.get_my_role() IN ('authority', 'admin'));

-- incident_updates:
--   SELECT: authority, admin, volunteer, and the incident's reporter
--   INSERT: authority, admin
DROP POLICY IF EXISTS "Incident updates viewable by staff or reporter" ON public.incident_updates;
CREATE POLICY "Incident updates viewable by staff or reporter"
    ON public.incident_updates FOR SELECT
    TO authenticated
    USING (
        public.get_my_role() IN ('volunteer', 'authority', 'admin')
        OR EXISTS (
            SELECT 1 FROM public.incidents i
            WHERE i.id = incident_updates.incident_id
              AND i.reporter_id = auth.uid()
        )
    );

DROP POLICY IF EXISTS "Authority and admin can insert incident updates" ON public.incident_updates;
CREATE POLICY "Authority and admin can insert incident updates"
    ON public.incident_updates FOR INSERT
    TO authenticated
    WITH CHECK (
        public.get_my_role() IN ('authority', 'admin')
        AND user_id = auth.uid()
    );

-- predictions & weather_snapshots:
--   SELECT for all authenticated users; INSERT/UPDATE only via service role
DROP POLICY IF EXISTS "Predictions readable by authenticated" ON public.predictions;
CREATE POLICY "Predictions readable by authenticated"
    ON public.predictions FOR SELECT
    TO authenticated
    USING (true);

DROP POLICY IF EXISTS "Weather snapshots readable by authenticated" ON public.weather_snapshots;
CREATE POLICY "Weather snapshots readable by authenticated"
    ON public.weather_snapshots FOR SELECT
    TO authenticated
    USING (true);

-- audit_logs:
--   SELECT only for admin; INSERT via service role (no INSERT policy)
DROP POLICY IF EXISTS "Audit logs readable by admin" ON public.audit_logs;
CREATE POLICY "Audit logs readable by admin"
    ON public.audit_logs FOR SELECT
    TO authenticated
    USING (public.get_my_role() = 'admin');

-- 7. Storage bucket policies for "incident-photos" (if Supabase storage schema exists)
DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM information_schema.tables
        WHERE table_schema = 'storage' AND table_name = 'objects'
    ) THEN
        EXECUTE 'DROP POLICY IF EXISTS "Authenticated users can upload incident photos" ON storage.objects';
        EXECUTE 'CREATE POLICY "Authenticated users can upload incident photos"
            ON storage.objects FOR INSERT TO authenticated
            WITH CHECK (bucket_id = ''incident-photos'' AND (storage.foldername(name))[1] = auth.uid()::text)';

        EXECUTE 'DROP POLICY IF EXISTS "Public read access for incident photos" ON storage.objects';
        EXECUTE 'CREATE POLICY "Public read access for incident photos"
            ON storage.objects FOR SELECT TO public
            USING (bucket_id = ''incident-photos'')';
    END IF;
END$$;
