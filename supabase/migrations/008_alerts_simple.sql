-- ==============================================================================
-- DisasterOps Simple Alerts, Notifications & User Preferences Migration
-- File: supabase/migrations/008_alerts_simple.sql
-- Depends on: 001_auth.sql, 002_core.sql, 003_seed_talukas.sql
-- ==============================================================================

-- 1. Extend profiles with home taluka and alert preferences
ALTER TABLE public.profiles
    ADD COLUMN IF NOT EXISTS taluka_id UUID REFERENCES public.talukas(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS alerts_enabled BOOLEAN NOT NULL DEFAULT true,
    ADD COLUMN IF NOT EXISTS sms_alerts_enabled BOOLEAN NOT NULL DEFAULT true;

CREATE INDEX IF NOT EXISTS idx_profiles_taluka_id
    ON public.profiles (taluka_id);

-- Allow unauthenticated registration page to read public Pune Division geography
DROP POLICY IF EXISTS "Districts readable by anon" ON public.districts;
CREATE POLICY "Districts readable by anon"
    ON public.districts FOR SELECT
    TO anon
    USING (true);

DROP POLICY IF EXISTS "Talukas readable by anon" ON public.talukas;
CREATE POLICY "Talukas readable by anon"
    ON public.talukas FOR SELECT
    TO anon
    USING (true);

-- Update handle_new_user() trigger to normalize Indian phone to +91XXXXXXXXXX
-- and store taluka_id from signup metadata.
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_raw_phone TEXT;
    v_digits TEXT;
    v_phone TEXT;
    v_taluka_raw TEXT;
    v_taluka_id UUID;
BEGIN
    v_raw_phone := btrim(COALESCE(new.raw_user_meta_data->>'phone', ''));
    IF v_raw_phone ~ '^\+91[6-9][0-9]{9}$' THEN
        v_phone := v_raw_phone;
    ELSIF v_raw_phone ~ '^91[6-9][0-9]{9}$' THEN
        v_phone := '+' || v_raw_phone;
    ELSIF v_raw_phone ~ '^[6-9][0-9]{9}$' THEN
        v_phone := '+91' || v_raw_phone;
    ELSE
        v_digits := regexp_replace(v_raw_phone, '\D', '', 'g');
        IF v_digits ~ '^91[6-9][0-9]{9}$' THEN
            v_phone := '+' || v_digits;
        ELSIF v_digits ~ '^[6-9][0-9]{9}$' THEN
            v_phone := '+91' || v_digits;
        ELSE
            v_phone := v_raw_phone;
        END IF;
    END IF;

    v_taluka_raw := NULLIF(btrim(COALESCE(new.raw_user_meta_data->>'taluka_id', '')), '');
    IF v_taluka_raw IS NOT NULL AND v_taluka_raw ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
        SELECT id INTO v_taluka_id FROM public.talukas WHERE id = v_taluka_raw::uuid;
    END IF;

    INSERT INTO public.profiles (id, full_name, phone, taluka_id, role, alerts_enabled, sms_alerts_enabled)
    VALUES (
        new.id,
        COALESCE(new.raw_user_meta_data->>'full_name', ''),
        v_phone,
        v_taluka_id,
        'citizen',
        true,
        true
    );
    RETURN new;
END;
$$;

-- 2. Alerts table
CREATE TABLE IF NOT EXISTS public.alerts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    disaster_type disaster_type NOT NULL,
    level risk_level NOT NULL,
    title TEXT NOT NULL,
    message TEXT NOT NULL CHECK (char_length(message) <= 300),
    taluka_ids UUID[] NOT NULL DEFAULT '{}',
    valid_until TIMESTAMPTZ NOT NULL,
    status TEXT NOT NULL DEFAULT 'sent' CHECK (status IN ('sent', 'cancelled')),
    source TEXT NOT NULL DEFAULT 'auto' CHECK (source IN ('auto', 'manual')),
    is_simulated BOOLEAN NOT NULL DEFAULT false,
    created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_alerts_status_valid_until
    ON public.alerts (status, valid_until DESC);

CREATE INDEX IF NOT EXISTS idx_alerts_created_at
    ON public.alerts (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_alerts_taluka_ids_gin
    ON public.alerts USING GIN (taluka_ids);

-- 3. Notifications table
CREATE TABLE IF NOT EXISTS public.notifications (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    alert_id UUID NOT NULL REFERENCES public.alerts(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    channel TEXT NOT NULL CHECK (channel IN ('in_app', 'sms')),
    status TEXT NOT NULL CHECK (status IN ('sent', 'skipped', 'failed', 'read')),
    skip_reason TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    read_at TIMESTAMPTZ,
    UNIQUE (alert_id, user_id, channel)
);

CREATE INDEX IF NOT EXISTS idx_notifications_user_created
    ON public.notifications (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_notifications_user_channel_status
    ON public.notifications (user_id, channel, status);

CREATE INDEX IF NOT EXISTS idx_notifications_alert_id
    ON public.notifications (alert_id);

-- 4. Enable Row Level Security (RLS)
ALTER TABLE public.alerts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;

-- Restrict client table privileges on alerts & notifications:
-- Authenticated users may only SELECT alerts/notifications and UPDATE read_at/status on own notifications.
REVOKE INSERT, UPDATE, DELETE ON public.alerts FROM authenticated, anon;
GRANT SELECT ON public.alerts TO authenticated;

REVOKE INSERT, UPDATE, DELETE ON public.notifications FROM authenticated, anon;
GRANT SELECT ON public.notifications TO authenticated;
GRANT UPDATE (read_at, status) ON public.notifications TO authenticated;

-- Alerts RLS: SELECT for authenticated users when their taluka is in taluka_ids; authority/admin see all
DROP POLICY IF EXISTS "Alerts readable by target taluka or authority" ON public.alerts;
CREATE POLICY "Alerts readable by target taluka or authority"
    ON public.alerts FOR SELECT
    TO authenticated
    USING (
        public.get_my_role() IN ('authority', 'admin')
        OR EXISTS (
            SELECT 1 FROM public.profiles p
            WHERE p.id = auth.uid()
              AND p.taluka_id IS NOT NULL
              AND p.taluka_id = ANY(alerts.taluka_ids)
        )
    );

-- Notifications RLS: SELECT and update read_at only on own notifications
DROP POLICY IF EXISTS "Users can select own notifications" ON public.notifications;
CREATE POLICY "Users can select own notifications"
    ON public.notifications FOR SELECT
    TO authenticated
    USING (user_id = auth.uid());

DROP POLICY IF EXISTS "Users can mark own notifications read" ON public.notifications;
CREATE POLICY "Users can mark own notifications read"
    ON public.notifications FOR UPDATE
    TO authenticated
    USING (user_id = auth.uid() AND channel = 'in_app')
    WITH CHECK (user_id = auth.uid() AND channel = 'in_app' AND status IN ('sent', 'read'));

-- 5. Enable Supabase Realtime on notifications
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
        IF NOT EXISTS (
            SELECT 1 FROM pg_publication_tables
            WHERE pubname = 'supabase_realtime'
              AND schemaname = 'public'
              AND tablename = 'notifications'
        ) THEN
            ALTER PUBLICATION supabase_realtime ADD TABLE public.notifications;
        END IF;
    END IF;
END$$;
