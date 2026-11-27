-- ==============================================================================
-- DisasterOps Scoped RBAC, Staff Scopes, Permission Matrix & RLS Helpers
-- File: supabase/migrations/010_roles_permissions.sql
-- Depends on: 001_auth.sql .. 009_public_views.sql, 010a_role_enum.sql
-- ==============================================================================

-- 1. Extend profiles with suspension & role audit metadata
ALTER TABLE public.profiles
    ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT true,
    ADD COLUMN IF NOT EXISTS suspended_reason TEXT,
    ADD COLUMN IF NOT EXISTS role_changed_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS role_changed_by UUID REFERENCES auth.users(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_profiles_role_active
    ON public.profiles (role, is_active);

-- 2. Extend notifications so role changes & task events can create in-app rows
ALTER TABLE public.notifications
    ALTER COLUMN alert_id DROP NOT NULL;

ALTER TABLE public.notifications
    ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT 'alert'
        CHECK (kind IN ('alert', 'role_change', 'task')),
    ADD COLUMN IF NOT EXISTS title TEXT,
    ADD COLUMN IF NOT EXISTS body TEXT,
    ADD COLUMN IF NOT EXISTS link_href TEXT;

-- 3. Permission matrix table (source of truth mirrored in web/lib/permissions.ts & api/permissions.py)
CREATE TABLE IF NOT EXISTS public.role_permissions (
    role public.user_role NOT NULL,
    permission TEXT NOT NULL,
    PRIMARY KEY (role, permission)
);

ALTER TABLE public.role_permissions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Role permissions readable by authenticated" ON public.role_permissions;
CREATE POLICY "Role permissions readable by authenticated"
    ON public.role_permissions FOR SELECT
    TO authenticated
    USING (true);

REVOKE INSERT, UPDATE, DELETE ON public.role_permissions FROM anon, authenticated;

-- Reset and seed exact matrix
DELETE FROM public.role_permissions;

INSERT INTO public.role_permissions (role, permission) VALUES
    -- admin: all 20 permissions
    ('admin', 'users.view'),
    ('admin', 'users.manage_roles'),
    ('admin', 'users.suspend'),
    ('admin', 'alerts.create'),
    ('admin', 'alerts.send'),
    ('admin', 'incidents.view_all'),
    ('admin', 'incidents.verify'),
    ('admin', 'tasks.create'),
    ('admin', 'tasks.assign'),
    ('admin', 'tasks.view_all'),
    ('admin', 'tasks.update_own'),
    ('admin', 'shelters.manage'),
    ('admin', 'shelters.update_occupancy'),
    ('admin', 'resources.manage'),
    ('admin', 'resources.request'),
    ('admin', 'resources.approve'),
    ('admin', 'teams.manage'),
    ('admin', 'teams.assign'),
    ('admin', 'audit.view'),
    ('admin', 'predictions.run'),

    -- authority: all except predictions.run and audit.view
    ('authority', 'users.view'),
    ('authority', 'users.manage_roles'),
    ('authority', 'users.suspend'),
    ('authority', 'alerts.create'),
    ('authority', 'alerts.send'),
    ('authority', 'incidents.view_all'),
    ('authority', 'incidents.verify'),
    ('authority', 'tasks.create'),
    ('authority', 'tasks.assign'),
    ('authority', 'tasks.view_all'),
    ('authority', 'tasks.update_own'),
    ('authority', 'shelters.manage'),
    ('authority', 'shelters.update_occupancy'),
    ('authority', 'resources.manage'),
    ('authority', 'resources.request'),
    ('authority', 'resources.approve'),
    ('authority', 'teams.manage'),
    ('authority', 'teams.assign'),
    ('authority', 'audit.view'),
    ('authority', 'predictions.run'),

    -- officer: verification, task management, resource requests, team assignment
    ('officer', 'incidents.view_all'),
    ('officer', 'incidents.verify'),
    ('officer', 'tasks.create'),
    ('officer', 'tasks.assign'),
    ('officer', 'tasks.view_all'),
    ('officer', 'resources.request'),
    ('officer', 'teams.assign'),

    -- shelter_manager: shelter ops, occupancy updates, resource requests, shelter tasks
    ('shelter_manager', 'shelters.manage'),
    ('shelter_manager', 'shelters.update_occupancy'),
    ('shelter_manager', 'resources.request'),
    ('shelter_manager', 'tasks.update_own'),
    ('shelter_manager', 'tasks.create'),

    -- rescue_manager: rescue teams, assignments, resource requests, rescue tasks
    ('rescue_manager', 'teams.manage'),
    ('rescue_manager', 'teams.assign'),
    ('rescue_manager', 'resources.request'),
    ('rescue_manager', 'tasks.update_own'),
    ('rescue_manager', 'tasks.create'),

    -- volunteer: update own / team tasks
    ('volunteer', 'tasks.update_own');
    -- citizen: no operational permissions

-- 4. Staff scopes table (multi-row scope assignments per staff user)
CREATE TABLE IF NOT EXISTS public.staff_scopes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    district_id UUID REFERENCES public.districts(id) ON DELETE CASCADE,
    taluka_id UUID REFERENCES public.talukas(id) ON DELETE CASCADE,
    shelter_id UUID REFERENCES public.shelters(id) ON DELETE CASCADE,
    team_id UUID REFERENCES public.rescue_teams(id) ON DELETE CASCADE,
    created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT chk_staff_scopes_at_least_one CHECK (
        district_id IS NOT NULL
        OR taluka_id IS NOT NULL
        OR shelter_id IS NOT NULL
        OR team_id IS NOT NULL
    )
);

CREATE INDEX IF NOT EXISTS idx_staff_scopes_user ON public.staff_scopes (user_id);
CREATE INDEX IF NOT EXISTS idx_staff_scopes_district ON public.staff_scopes (district_id);
CREATE INDEX IF NOT EXISTS idx_staff_scopes_taluka ON public.staff_scopes (taluka_id);
CREATE INDEX IF NOT EXISTS idx_staff_scopes_shelter ON public.staff_scopes (shelter_id);
CREATE INDEX IF NOT EXISTS idx_staff_scopes_team ON public.staff_scopes (team_id);

ALTER TABLE public.staff_scopes ENABLE ROW LEVEL SECURITY;
REVOKE INSERT, UPDATE, DELETE ON public.staff_scopes FROM anon, authenticated;

-- 5. SECURITY DEFINER STABLE RBAC & Scope Helpers

CREATE OR REPLACE FUNCTION public.is_account_active()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT CASE
        WHEN auth.uid() IS NULL THEN
            current_setting('role', true) IN ('service_role', 'postgres', 'supabase_admin')
        ELSE COALESCE(
            (SELECT p.is_active FROM public.profiles p WHERE p.id = auth.uid()),
            false
        )
    END;
$$;

CREATE OR REPLACE FUNCTION public.has_permission(perm TEXT)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_role public.user_role;
    v_active BOOLEAN;
    v_pg_role TEXT;
BEGIN
    IF auth.uid() IS NULL THEN
        v_pg_role := current_setting('role', true);
        RETURN v_pg_role IN ('service_role', 'postgres', 'supabase_admin');
    END IF;

    SELECT p.role, p.is_active
    INTO v_role, v_active
    FROM public.profiles p
    WHERE p.id = auth.uid();

    IF NOT FOUND OR NOT COALESCE(v_active, false) THEN
        RETURN false;
    END IF;

    IF v_role = 'admin'::public.user_role THEN
        RETURN true;
    END IF;

    RETURN EXISTS (
        SELECT 1
        FROM public.role_permissions rp
        WHERE rp.role = v_role
          AND rp.permission = perm
    );
END;
$$;

CREATE OR REPLACE FUNCTION public.in_scope_district(p_district_id UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_role public.user_role;
    v_active BOOLEAN;
    v_has_scopes BOOLEAN;
BEGIN
    IF v_uid IS NULL THEN
        RETURN current_setting('role', true) IN ('service_role', 'postgres', 'supabase_admin');
    END IF;

    SELECT p.role, p.is_active
    INTO v_role, v_active
    FROM public.profiles p
    WHERE p.id = v_uid;

    IF NOT FOUND OR NOT COALESCE(v_active, false) THEN
        RETURN false;
    END IF;

    IF v_role = 'admin'::public.user_role THEN
        RETURN true;
    END IF;

    IF p_district_id IS NULL THEN
        RETURN false;
    END IF;

    SELECT EXISTS (
        SELECT 1 FROM public.staff_scopes ss WHERE ss.user_id = v_uid
    ) INTO v_has_scopes;

    -- Backwards-compatibility: legacy pre-010 authority with zero scope rows keeps division-wide access
    -- Once any scope row is assigned, authority is strictly bound to its staff_scopes.
    IF v_role = 'authority'::public.user_role AND NOT v_has_scopes THEN
        RETURN true;
    END IF;

    IF NOT v_has_scopes THEN
        RETURN false;
    END IF;

    RETURN EXISTS (
        SELECT 1
        FROM public.staff_scopes ss
        LEFT JOIN public.talukas st ON st.id = ss.taluka_id
        LEFT JOIN public.shelters sh ON sh.id = ss.shelter_id
        LEFT JOIN public.talukas sht ON sht.id = sh.taluka_id
        LEFT JOIN public.rescue_teams rt ON rt.id = ss.team_id
        LEFT JOIN public.talukas rtt ON rtt.id = rt.taluka_id
        WHERE ss.user_id = v_uid
          AND (
              ss.district_id = p_district_id
              OR st.district_id = p_district_id
              OR sht.district_id = p_district_id
              OR rtt.district_id = p_district_id
          )
    );
END;
$$;

CREATE OR REPLACE FUNCTION public.in_scope_taluka(p_taluka_id UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_role public.user_role;
    v_active BOOLEAN;
    v_has_scopes BOOLEAN;
    v_district_id UUID;
BEGIN
    IF v_uid IS NULL THEN
        RETURN current_setting('role', true) IN ('service_role', 'postgres', 'supabase_admin');
    END IF;

    SELECT p.role, p.is_active
    INTO v_role, v_active
    FROM public.profiles p
    WHERE p.id = v_uid;

    IF NOT FOUND OR NOT COALESCE(v_active, false) THEN
        RETURN false;
    END IF;

    IF v_role = 'admin'::public.user_role THEN
        RETURN true;
    END IF;

    IF p_taluka_id IS NULL THEN
        RETURN false;
    END IF;

    SELECT EXISTS (
        SELECT 1 FROM public.staff_scopes ss WHERE ss.user_id = v_uid
    ) INTO v_has_scopes;

    IF v_role = 'authority'::public.user_role AND NOT v_has_scopes THEN
        RETURN true;
    END IF;

    IF NOT v_has_scopes THEN
        RETURN false;
    END IF;

    SELECT district_id INTO v_district_id
    FROM public.talukas
    WHERE id = p_taluka_id;

    RETURN EXISTS (
        SELECT 1
        FROM public.staff_scopes ss
        LEFT JOIN public.shelters sh ON sh.id = ss.shelter_id
        LEFT JOIN public.rescue_teams rt ON rt.id = ss.team_id
        WHERE ss.user_id = v_uid
          AND (
              ss.taluka_id = p_taluka_id
              OR (v_district_id IS NOT NULL AND ss.district_id = v_district_id)
              OR sh.taluka_id = p_taluka_id
              OR rt.taluka_id = p_taluka_id
          )
    );
END;
$$;

CREATE OR REPLACE FUNCTION public.in_scope_shelter(p_shelter_id UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_role public.user_role;
    v_active BOOLEAN;
    v_has_scopes BOOLEAN;
    v_taluka_id UUID;
    v_district_id UUID;
BEGIN
    IF v_uid IS NULL THEN
        RETURN current_setting('role', true) IN ('service_role', 'postgres', 'supabase_admin');
    END IF;

    SELECT p.role, p.is_active
    INTO v_role, v_active
    FROM public.profiles p
    WHERE p.id = v_uid;

    IF NOT FOUND OR NOT COALESCE(v_active, false) THEN
        RETURN false;
    END IF;

    IF v_role = 'admin'::public.user_role THEN
        RETURN true;
    END IF;

    IF p_shelter_id IS NULL THEN
        RETURN false;
    END IF;

    SELECT EXISTS (
        SELECT 1 FROM public.staff_scopes ss WHERE ss.user_id = v_uid
    ) INTO v_has_scopes;

    IF v_role = 'authority'::public.user_role AND NOT v_has_scopes THEN
        RETURN true;
    END IF;

    IF NOT v_has_scopes THEN
        RETURN false;
    END IF;

    SELECT s.taluka_id, t.district_id
    INTO v_taluka_id, v_district_id
    FROM public.shelters s
    JOIN public.talukas t ON t.id = s.taluka_id
    WHERE s.id = p_shelter_id;

    RETURN EXISTS (
        SELECT 1
        FROM public.staff_scopes ss
        WHERE ss.user_id = v_uid
          AND (
              ss.shelter_id = p_shelter_id
              OR (v_taluka_id IS NOT NULL AND ss.taluka_id = v_taluka_id)
              OR (v_district_id IS NOT NULL AND ss.district_id = v_district_id)
          )
    );
END;
$$;

CREATE OR REPLACE FUNCTION public.in_scope_team(p_team_id UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_role public.user_role;
    v_active BOOLEAN;
    v_has_scopes BOOLEAN;
    v_taluka_id UUID;
    v_district_id UUID;
BEGIN
    IF v_uid IS NULL THEN
        RETURN current_setting('role', true) IN ('service_role', 'postgres', 'supabase_admin');
    END IF;

    SELECT p.role, p.is_active
    INTO v_role, v_active
    FROM public.profiles p
    WHERE p.id = v_uid;

    IF NOT FOUND OR NOT COALESCE(v_active, false) THEN
        RETURN false;
    END IF;

    IF v_role = 'admin'::public.user_role THEN
        RETURN true;
    END IF;

    IF p_team_id IS NULL THEN
        RETURN false;
    END IF;

    SELECT EXISTS (
        SELECT 1 FROM public.staff_scopes ss WHERE ss.user_id = v_uid
    ) INTO v_has_scopes;

    IF v_role = 'authority'::public.user_role AND NOT v_has_scopes THEN
        RETURN true;
    END IF;

    IF NOT v_has_scopes THEN
        RETURN false;
    END IF;

    SELECT rt.taluka_id, t.district_id
    INTO v_taluka_id, v_district_id
    FROM public.rescue_teams rt
    JOIN public.talukas t ON t.id = rt.taluka_id
    WHERE rt.id = p_team_id;

    RETURN EXISTS (
        SELECT 1
        FROM public.staff_scopes ss
        WHERE ss.user_id = v_uid
          AND (
              ss.team_id = p_team_id
              OR (v_taluka_id IS NOT NULL AND ss.taluka_id = v_taluka_id)
              OR (v_district_id IS NOT NULL AND ss.district_id = v_district_id)
          )
    );
END;
$$;

CREATE OR REPLACE FUNCTION public.can_manage_role(target_role public.user_role)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_role public.user_role;
    v_active BOOLEAN;
BEGIN
    IF v_uid IS NULL THEN
        RETURN current_setting('role', true) IN ('service_role', 'postgres', 'supabase_admin');
    END IF;

    SELECT p.role, p.is_active
    INTO v_role, v_active
    FROM public.profiles p
    WHERE p.id = v_uid;

    IF NOT FOUND OR NOT COALESCE(v_active, false) THEN
        RETURN false;
    END IF;

    IF NOT public.has_permission('users.manage_roles') THEN
        RETURN false;
    END IF;

    IF v_role = 'admin'::public.user_role THEN
        RETURN true;
    END IF;

    IF v_role = 'authority'::public.user_role THEN
        RETURN target_role IN (
            'officer'::public.user_role,
            'shelter_manager'::public.user_role,
            'rescue_manager'::public.user_role,
            'volunteer'::public.user_role,
            'citizen'::public.user_role
        );
    END IF;

    RETURN false;
END;
$$;

-- 6. RLS policy updates replacing hardcoded ('authority', 'admin') with has_permission() + scope

-- staff_scopes RLS
DROP POLICY IF EXISTS "Staff scopes readable by self or authorized managers" ON public.staff_scopes;
CREATE POLICY "Staff scopes readable by self or authorized managers"
    ON public.staff_scopes FOR SELECT
    TO authenticated
    USING (
        public.is_account_active()
        AND (
            user_id = auth.uid()
            OR public.get_my_role() = 'admin'::public.user_role
            OR (
                (public.has_permission('users.view') OR public.get_my_role() = 'officer'::public.user_role)
                AND (
                    SELECT p.role <> 'admin'::public.user_role
                    FROM public.profiles p
                    WHERE p.id = staff_scopes.user_id
                )
            )
        )
    );

-- profiles RLS: keep own select, allow users.view/officer scoped read on non-admin profiles (phone masked in API)
DROP POLICY IF EXISTS "Users can select own profile" ON public.profiles;
CREATE POLICY "Users can select own profile"
    ON public.profiles FOR SELECT
    TO authenticated
    USING (
        auth.uid() = id
        OR public.get_my_role() = 'admin'::public.user_role
        OR (
            public.is_account_active()
            AND (public.has_permission('users.view') OR public.get_my_role() = 'officer'::public.user_role)
            AND role <> 'admin'::public.user_role
        )
    );

-- incidents RLS
DROP POLICY IF EXISTS "Incidents viewable by reporter or responders" ON public.incidents;
CREATE POLICY "Incidents viewable by reporter or responders"
    ON public.incidents FOR SELECT
    TO authenticated
    USING (
        public.is_account_active()
        AND (
            (reporter_id IS NOT NULL AND reporter_id = auth.uid())
            OR (is_guest = false AND public.get_my_role() = 'volunteer'::public.user_role)
            OR (public.has_permission('incidents.view_all') AND public.in_scope_taluka(taluka_id))
            OR (
                public.get_my_role() IN ('shelter_manager'::public.user_role, 'rescue_manager'::public.user_role)
                AND is_guest = false
                AND public.in_scope_taluka(taluka_id)
            )
        )
    );

DROP POLICY IF EXISTS "Authority and admin can update incidents" ON public.incidents;
CREATE POLICY "Authority and admin can update incidents"
    ON public.incidents FOR UPDATE
    TO authenticated
    USING (
        public.has_permission('incidents.verify')
        AND public.in_scope_taluka(taluka_id)
    )
    WITH CHECK (
        public.has_permission('incidents.verify')
        AND public.in_scope_taluka(taluka_id)
    );

-- incident_updates RLS
DROP POLICY IF EXISTS "Incident updates viewable by authorized users" ON public.incident_updates;
CREATE POLICY "Incident updates viewable by authorized users"
    ON public.incident_updates FOR SELECT
    TO authenticated
    USING (
        public.is_account_active()
        AND (
            public.get_my_role() IN ('volunteer'::public.user_role, 'shelter_manager'::public.user_role, 'rescue_manager'::public.user_role)
            OR public.has_permission('incidents.view_all')
            OR EXISTS (
                SELECT 1 FROM public.incidents i
                WHERE i.id = incident_updates.incident_id
                  AND i.reporter_id = auth.uid()
            )
        )
    );

DROP POLICY IF EXISTS "Authority and admin can insert incident updates" ON public.incident_updates;
CREATE POLICY "Authority and admin can insert incident updates"
    ON public.incident_updates FOR INSERT
    TO authenticated
    WITH CHECK (
        user_id = auth.uid()
        AND public.has_permission('incidents.verify')
        AND EXISTS (
            SELECT 1 FROM public.incidents i
            WHERE i.id = incident_updates.incident_id
              AND public.in_scope_taluka(i.taluka_id)
        )
    );

-- shelters RLS
DROP POLICY IF EXISTS "Shelters writable by authority and admin" ON public.shelters;
CREATE POLICY "Shelters writable by authority and admin"
    ON public.shelters FOR ALL
    TO authenticated
    USING (
        public.has_permission('shelters.manage')
        AND public.in_scope_shelter(id)
    )
    WITH CHECK (
        public.has_permission('shelters.manage')
        AND public.in_scope_taluka(taluka_id)
    );

-- resource_stock RLS
DROP POLICY IF EXISTS "Resource stock writable by authority and admin" ON public.resource_stock;
CREATE POLICY "Resource stock writable by authority and admin"
    ON public.resource_stock FOR ALL
    TO authenticated
    USING (
        public.has_permission('resources.manage')
        AND public.in_scope_taluka(taluka_id)
    )
    WITH CHECK (
        public.has_permission('resources.manage')
        AND public.in_scope_taluka(taluka_id)
    );

-- rescue_teams RLS
DROP POLICY IF EXISTS "Rescue teams writable by authority and admin" ON public.rescue_teams;
CREATE POLICY "Rescue teams writable by authority and admin"
    ON public.rescue_teams FOR ALL
    TO authenticated
    USING (
        public.has_permission('teams.manage')
        AND public.in_scope_team(id)
    )
    WITH CHECK (
        public.has_permission('teams.manage')
        AND public.in_scope_taluka(taluka_id)
    );

-- team_members RLS
DROP POLICY IF EXISTS "Team members readable by staff or self" ON public.team_members;
CREATE POLICY "Team members readable by staff or self"
    ON public.team_members FOR SELECT
    TO authenticated
    USING (
        public.is_account_active()
        AND (
            user_id = auth.uid()
            OR (
                (public.has_permission('teams.manage') OR public.has_permission('teams.assign'))
                AND public.in_scope_team(team_id)
            )
            OR public.get_my_role() IN ('authority'::public.user_role, 'admin'::public.user_role)
        )
    );

DROP POLICY IF EXISTS "Team members writable by authority and admin" ON public.team_members;
CREATE POLICY "Team members writable by authority and admin"
    ON public.team_members FOR ALL
    TO authenticated
    USING (
        public.has_permission('teams.manage')
        AND public.in_scope_team(team_id)
    )
    WITH CHECK (
        public.has_permission('teams.manage')
        AND public.in_scope_team(team_id)
    );

-- allocations RLS
DROP POLICY IF EXISTS "Allocations readable by authorized users" ON public.allocations;
CREATE POLICY "Allocations readable by authorized users"
    ON public.allocations FOR SELECT
    TO authenticated
    USING (
        public.is_account_active()
        AND (
            public.get_my_role() = 'admin'::public.user_role
            OR (
                public.has_permission('resources.approve')
                AND EXISTS (
                    SELECT 1 FROM public.incidents i
                    WHERE i.id = allocations.incident_id
                      AND public.in_scope_taluka(i.taluka_id)
                )
            )
            OR (
                public.has_permission('resources.request')
                AND requested_by = auth.uid()
            )
            OR (
                public.has_permission('teams.assign')
                AND kind = 'team'
                AND public.in_scope_team(team_id)
            )
            OR (
                public.get_my_role() IN ('volunteer'::public.user_role, 'rescue_manager'::public.user_role)
                AND team_id IS NOT NULL
                AND (
                    EXISTS (
                        SELECT 1 FROM public.team_members tm
                        WHERE tm.team_id = allocations.team_id
                          AND tm.user_id = auth.uid()
                    )
                    OR EXISTS (
                        SELECT 1 FROM public.rescue_teams rt
                        WHERE rt.id = allocations.team_id
                          AND rt.lead_user_id = auth.uid()
                    )
                    OR (public.get_my_role() = 'rescue_manager'::public.user_role AND public.in_scope_team(allocations.team_id))
                )
            )
            OR EXISTS (
                SELECT 1 FROM public.incidents i
                WHERE i.id = allocations.incident_id
                  AND i.reporter_id = auth.uid()
            )
        )
    );

DROP POLICY IF EXISTS "Allocations insertable by authority and admin" ON public.allocations;
CREATE POLICY "Allocations insertable by authority and admin"
    ON public.allocations FOR INSERT
    TO authenticated
    WITH CHECK (
        requested_by = auth.uid()
        AND (
            (
                public.has_permission('resources.approve')
                AND EXISTS (
                    SELECT 1 FROM public.incidents i
                    WHERE i.id = allocations.incident_id
                      AND public.in_scope_taluka(i.taluka_id)
                )
            )
            OR (
                public.has_permission('resources.request')
                AND status = 'requested'
                AND (
                    shelter_id IS NULL
                    OR public.in_scope_shelter(shelter_id)
                )
            )
        )
    );

DROP POLICY IF EXISTS "Allocations updatable by authority and admin" ON public.allocations;
CREATE POLICY "Allocations updatable by authority and admin"
    ON public.allocations FOR UPDATE
    TO authenticated
    USING (
        public.has_permission('resources.approve')
        AND EXISTS (
            SELECT 1 FROM public.incidents i
            WHERE i.id = allocations.incident_id
              AND public.in_scope_taluka(i.taluka_id)
        )
    )
    WITH CHECK (
        public.has_permission('resources.approve')
        AND EXISTS (
            SELECT 1 FROM public.incidents i
            WHERE i.id = allocations.incident_id
              AND public.in_scope_taluka(i.taluka_id)
        )
    );

-- alerts, alert_events, prediction_runs, audit_logs
DROP POLICY IF EXISTS "Alerts readable by target taluka or authority" ON public.alerts;
CREATE POLICY "Alerts readable by target taluka or authority"
    ON public.alerts FOR SELECT
    TO authenticated
    USING (
        public.is_account_active()
        AND (
            public.has_permission('alerts.create')
            OR EXISTS (
                SELECT 1 FROM public.profiles p
                WHERE p.id = auth.uid()
                  AND p.taluka_id IS NOT NULL
                  AND p.taluka_id = ANY(alerts.taluka_ids)
            )
        )
    );

DROP POLICY IF EXISTS "Alert events readable by authority and admin" ON public.alert_events;
CREATE POLICY "Alert events readable by authority and admin"
    ON public.alert_events FOR SELECT
    TO authenticated
    USING (
        public.has_permission('alerts.create')
        AND public.in_scope_taluka(taluka_id)
    );

DROP POLICY IF EXISTS "Prediction runs readable by authority and admin" ON public.prediction_runs;
CREATE POLICY "Prediction runs readable by authority and admin"
    ON public.prediction_runs FOR SELECT
    TO authenticated
    USING (public.has_permission('incidents.view_all'));

DROP POLICY IF EXISTS "Audit logs readable by admin" ON public.audit_logs;
CREATE POLICY "Audit logs readable by admin"
    ON public.audit_logs FOR SELECT
    TO authenticated
    USING (public.has_permission('audit.view'));

-- 7. Update atomic shelter occupancy RPC so scoped shelter_managers can adjust their assigned shelters
CREATE OR REPLACE FUNCTION public.adjust_shelter_occupancy(
    p_shelter_id UUID,
    p_delta INT,
    p_note TEXT DEFAULT NULL,
    p_allocation_id UUID DEFAULT NULL
)
RETURNS public.shelters
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_shelter public.shelters%ROWTYPE;
    v_updated public.shelters%ROWTYPE;
    v_new_occ INT;
    v_actor UUID;
BEGIN
    IF NOT public.has_permission('shelters.update_occupancy') THEN
        RAISE EXCEPTION 'Forbidden: missing shelters.update_occupancy permission';
    END IF;

    IF NOT public.in_scope_shelter(p_shelter_id) THEN
        RAISE EXCEPTION 'Forbidden: shelter is outside your assigned scope';
    END IF;

    v_actor := auth.uid();

    SELECT * INTO v_shelter
    FROM public.shelters
    WHERE id = p_shelter_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Shelter not found';
    END IF;

    IF NOT v_shelter.is_active THEN
        RAISE EXCEPTION 'Shelter is inactive';
    END IF;

    IF p_delta > 0 AND v_shelter.status = 'closed' THEN
        RAISE EXCEPTION 'Cannot add occupants to a closed shelter';
    END IF;

    v_new_occ := v_shelter.current_occupancy + p_delta;

    IF v_new_occ < 0 THEN
        RAISE EXCEPTION 'Shelter occupancy cannot go below 0 (current: %, delta: %)', v_shelter.current_occupancy, p_delta;
    END IF;

    IF v_new_occ > v_shelter.capacity THEN
        RAISE EXCEPTION 'Shelter occupancy cannot exceed capacity % (current: %, delta: %)', v_shelter.capacity, v_shelter.current_occupancy, p_delta;
    END IF;

    UPDATE public.shelters
    SET current_occupancy = v_new_occ
    WHERE id = p_shelter_id
    RETURNING * INTO v_updated;

    IF p_allocation_id IS NOT NULL THEN
        INSERT INTO public.allocation_events (allocation_id, user_id, old_status, new_status, note)
        SELECT
            a.id,
            v_actor,
            a.status,
            a.status,
            COALESCE(p_note, format('Shelter occupancy adjusted by %s (%s -> %s / %s)', p_delta, v_shelter.current_occupancy, v_updated.current_occupancy, v_updated.capacity))
        FROM public.allocations a
        WHERE a.id = p_allocation_id;
    END IF;

    INSERT INTO public.audit_logs (user_id, action, entity, entity_id, details)
    VALUES (
        v_actor,
        'shelter.occupancy_adjusted',
        'shelter',
        p_shelter_id::text,
        jsonb_build_object(
            'delta', p_delta,
            'note', p_note,
            'allocation_id', p_allocation_id,
            'before', jsonb_build_object(
                'current_occupancy', v_shelter.current_occupancy,
                'status', v_shelter.status
            ),
            'after', jsonb_build_object(
                'current_occupancy', v_updated.current_occupancy,
                'status', v_updated.status
            )
        )
    );

    RETURN v_updated;
END;
$$;
