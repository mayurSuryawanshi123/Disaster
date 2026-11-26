-- ==============================================================================
-- DisasterOps Shelters, Relief Resources, Rescue Teams & Allocations Migration
-- File: supabase/migrations/007_resources.sql
-- Depends on: 001_auth.sql, 002_core.sql, 003_seed_talukas.sql
-- ==============================================================================

-- 1. Domain Enums
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'shelter_status') THEN
        CREATE TYPE shelter_status AS ENUM ('open', 'near_full', 'full', 'closed');
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'resource_category') THEN
        CREATE TYPE resource_category AS ENUM (
            'food',
            'water',
            'medical',
            'shelter_kit',
            'rescue_equipment',
            'transport',
            'other'
        );
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'team_status') THEN
        CREATE TYPE team_status AS ENUM ('available', 'deployed', 'off_duty');
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'allocation_kind') THEN
        CREATE TYPE allocation_kind AS ENUM ('resource', 'shelter', 'team');
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'allocation_status') THEN
        CREATE TYPE allocation_status AS ENUM (
            'requested',
            'approved',
            'dispatched',
            'delivered',
            'cancelled'
        );
    END IF;
END$$;

-- 2. Tables

-- Shelters
CREATE TABLE IF NOT EXISTS public.shelters (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL,
    taluka_id UUID NOT NULL REFERENCES public.talukas(id) ON DELETE RESTRICT,
    address TEXT NOT NULL,
    lat DOUBLE PRECISION NOT NULL,
    lon DOUBLE PRECISION NOT NULL,
    capacity INT NOT NULL CHECK (capacity > 0),
    current_occupancy INT NOT NULL DEFAULT 0 CHECK (current_occupancy >= 0 AND current_occupancy <= capacity),
    contact_name TEXT NOT NULL,
    contact_phone TEXT NOT NULL,
    has_food BOOLEAN NOT NULL DEFAULT false,
    has_water BOOLEAN NOT NULL DEFAULT false,
    has_medical BOOLEAN NOT NULL DEFAULT false,
    status shelter_status NOT NULL DEFAULT 'open',
    is_active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Trigger to compute shelter status from occupancy (<85% open, 85-99% near_full, 100% full)
-- 'closed' is preserved when set manually.
CREATE OR REPLACE FUNCTION public.sync_shelter_status()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    NEW.updated_at = now();

    IF NEW.status = 'closed' THEN
        RETURN NEW;
    END IF;

    IF NEW.current_occupancy >= NEW.capacity THEN
        NEW.status = 'full';
    ELSIF NEW.current_occupancy * 100 >= NEW.capacity * 85 THEN
        NEW.status = 'near_full';
    ELSE
        NEW.status = 'open';
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_shelters_sync_status ON public.shelters;
CREATE TRIGGER trg_shelters_sync_status
    BEFORE INSERT OR UPDATE ON public.shelters
    FOR EACH ROW EXECUTE FUNCTION public.sync_shelter_status();

-- Resource Types (seeded with 12 standard relief items)
CREATE TABLE IF NOT EXISTS public.resource_types (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL UNIQUE,
    unit TEXT NOT NULL,
    category resource_category NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO public.resource_types (name, unit, category)
VALUES
    ('Food Packets', 'packets', 'food'),
    ('Drinking Water', 'litres', 'water'),
    ('First-Aid Kits', 'kits', 'medical'),
    ('Blankets', 'pieces', 'shelter_kit'),
    ('Tents', 'units', 'shelter_kit'),
    ('Life Jackets', 'pieces', 'rescue_equipment'),
    ('Rescue Boats', 'units', 'rescue_equipment'),
    ('Stretchers', 'units', 'medical'),
    ('Torches', 'units', 'rescue_equipment'),
    ('Ambulances', 'vehicles', 'transport'),
    ('Tarpaulins', 'sheets', 'shelter_kit'),
    ('Generators', 'units', 'other')
ON CONFLICT (name) DO NOTHING;

-- Resource Stock (per resource_type + taluka storage location)
CREATE TABLE IF NOT EXISTS public.resource_stock (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    resource_type_id UUID NOT NULL REFERENCES public.resource_types(id) ON DELETE RESTRICT,
    taluka_id UUID NOT NULL REFERENCES public.talukas(id) ON DELETE RESTRICT,
    quantity_available INT NOT NULL DEFAULT 0 CHECK (quantity_available >= 0),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (resource_type_id, taluka_id)
);

DROP TRIGGER IF EXISTS trg_resource_stock_updated_at ON public.resource_stock;
CREATE TRIGGER trg_resource_stock_updated_at
    BEFORE UPDATE ON public.resource_stock
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Rescue Teams
CREATE TABLE IF NOT EXISTS public.rescue_teams (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL,
    taluka_id UUID NOT NULL REFERENCES public.talukas(id) ON DELETE RESTRICT,
    lead_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    member_count INT NOT NULL DEFAULT 1 CHECK (member_count >= 0),
    speciality TEXT NOT NULL,
    status team_status NOT NULL DEFAULT 'available',
    lat DOUBLE PRECISION,
    lon DOUBLE PRECISION,
    is_active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

DROP TRIGGER IF EXISTS trg_rescue_teams_updated_at ON public.rescue_teams;
CREATE TRIGGER trg_rescue_teams_updated_at
    BEFORE UPDATE ON public.rescue_teams
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Team Members (volunteer role users assigned to rescue teams)
CREATE TABLE IF NOT EXISTS public.team_members (
    team_id UUID NOT NULL REFERENCES public.rescue_teams(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (team_id, user_id)
);

-- Allocations (resources, shelters, rescue teams assigned to incidents)
CREATE TABLE IF NOT EXISTS public.allocations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    incident_id UUID NOT NULL REFERENCES public.incidents(id) ON DELETE RESTRICT,
    kind allocation_kind NOT NULL,
    resource_type_id UUID REFERENCES public.resource_types(id) ON DELETE RESTRICT,
    quantity INT CHECK (quantity IS NULL OR quantity > 0),
    shelter_id UUID REFERENCES public.shelters(id) ON DELETE RESTRICT,
    team_id UUID REFERENCES public.rescue_teams(id) ON DELETE RESTRICT,
    from_taluka_id UUID REFERENCES public.talukas(id) ON DELETE RESTRICT,
    status allocation_status NOT NULL DEFAULT 'requested',
    requested_by UUID NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
    approved_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    note TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT chk_allocations_kind_columns CHECK (
        (
            kind = 'resource'
            AND resource_type_id IS NOT NULL
            AND quantity IS NOT NULL
            AND quantity > 0
            AND from_taluka_id IS NOT NULL
            AND shelter_id IS NULL
            AND team_id IS NULL
        ) OR (
            kind = 'shelter'
            AND shelter_id IS NOT NULL
            AND resource_type_id IS NULL
            AND team_id IS NULL
            AND from_taluka_id IS NULL
            AND (quantity IS NULL OR quantity > 0)
        ) OR (
            kind = 'team'
            AND team_id IS NOT NULL
            AND resource_type_id IS NULL
            AND quantity IS NULL
            AND shelter_id IS NULL
            AND from_taluka_id IS NULL
        )
    )
);

DROP TRIGGER IF EXISTS trg_allocations_updated_at ON public.allocations;
CREATE TRIGGER trg_allocations_updated_at
    BEFORE UPDATE ON public.allocations
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Allocation Events (status transition log per allocation)
CREATE TABLE IF NOT EXISTS public.allocation_events (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    allocation_id UUID NOT NULL REFERENCES public.allocations(id) ON DELETE CASCADE,
    user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    old_status allocation_status,
    new_status allocation_status NOT NULL,
    note TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 3. Indexes (all foreign keys + status, created_at desc)
CREATE INDEX IF NOT EXISTS idx_shelters_taluka ON public.shelters (taluka_id);
CREATE INDEX IF NOT EXISTS idx_shelters_status ON public.shelters (status);

CREATE INDEX IF NOT EXISTS idx_resource_stock_resource_type ON public.resource_stock (resource_type_id);
CREATE INDEX IF NOT EXISTS idx_resource_stock_taluka ON public.resource_stock (taluka_id);

CREATE INDEX IF NOT EXISTS idx_rescue_teams_taluka ON public.rescue_teams (taluka_id);
CREATE INDEX IF NOT EXISTS idx_rescue_teams_lead_user ON public.rescue_teams (lead_user_id);
CREATE INDEX IF NOT EXISTS idx_rescue_teams_status ON public.rescue_teams (status);

CREATE INDEX IF NOT EXISTS idx_team_members_user ON public.team_members (user_id);

CREATE INDEX IF NOT EXISTS idx_allocations_incident ON public.allocations (incident_id);
CREATE INDEX IF NOT EXISTS idx_allocations_resource_type ON public.allocations (resource_type_id);
CREATE INDEX IF NOT EXISTS idx_allocations_shelter ON public.allocations (shelter_id);
CREATE INDEX IF NOT EXISTS idx_allocations_team ON public.allocations (team_id);
CREATE INDEX IF NOT EXISTS idx_allocations_from_taluka ON public.allocations (from_taluka_id);
CREATE INDEX IF NOT EXISTS idx_allocations_requested_by ON public.allocations (requested_by);
CREATE INDEX IF NOT EXISTS idx_allocations_approved_by ON public.allocations (approved_by);
CREATE INDEX IF NOT EXISTS idx_allocations_status_created ON public.allocations (status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_allocation_events_allocation_created ON public.allocation_events (allocation_id, created_at ASC);
CREATE INDEX IF NOT EXISTS idx_allocation_events_user ON public.allocation_events (user_id);

-- 4. Enable Row Level Security
ALTER TABLE public.shelters ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.resource_types ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.resource_stock ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rescue_teams ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.team_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.allocations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.allocation_events ENABLE ROW LEVEL SECURITY;

-- 5. RLS Policies

-- shelters: SELECT for all authenticated; writes for authority & admin
DROP POLICY IF EXISTS "Shelters readable by authenticated" ON public.shelters;
CREATE POLICY "Shelters readable by authenticated"
    ON public.shelters FOR SELECT
    TO authenticated
    USING (true);

DROP POLICY IF EXISTS "Shelters writable by authority and admin" ON public.shelters;
CREATE POLICY "Shelters writable by authority and admin"
    ON public.shelters FOR ALL
    TO authenticated
    USING (public.get_my_role() IN ('authority', 'admin'))
    WITH CHECK (public.get_my_role() IN ('authority', 'admin'));

-- resource_types: SELECT for all authenticated; writes for authority & admin
DROP POLICY IF EXISTS "Resource types readable by authenticated" ON public.resource_types;
CREATE POLICY "Resource types readable by authenticated"
    ON public.resource_types FOR SELECT
    TO authenticated
    USING (true);

DROP POLICY IF EXISTS "Resource types writable by authority and admin" ON public.resource_types;
CREATE POLICY "Resource types writable by authority and admin"
    ON public.resource_types FOR ALL
    TO authenticated
    USING (public.get_my_role() IN ('authority', 'admin'))
    WITH CHECK (public.get_my_role() IN ('authority', 'admin'));

-- resource_stock: SELECT for all authenticated; writes for authority & admin
DROP POLICY IF EXISTS "Resource stock readable by authenticated" ON public.resource_stock;
CREATE POLICY "Resource stock readable by authenticated"
    ON public.resource_stock FOR SELECT
    TO authenticated
    USING (true);

DROP POLICY IF EXISTS "Resource stock writable by authority and admin" ON public.resource_stock;
CREATE POLICY "Resource stock writable by authority and admin"
    ON public.resource_stock FOR ALL
    TO authenticated
    USING (public.get_my_role() IN ('authority', 'admin'))
    WITH CHECK (public.get_my_role() IN ('authority', 'admin'));

-- rescue_teams: SELECT for all authenticated; writes for authority & admin
DROP POLICY IF EXISTS "Rescue teams readable by authenticated" ON public.rescue_teams;
CREATE POLICY "Rescue teams readable by authenticated"
    ON public.rescue_teams FOR SELECT
    TO authenticated
    USING (true);

DROP POLICY IF EXISTS "Rescue teams writable by authority and admin" ON public.rescue_teams;
CREATE POLICY "Rescue teams writable by authority and admin"
    ON public.rescue_teams FOR ALL
    TO authenticated
    USING (public.get_my_role() IN ('authority', 'admin'))
    WITH CHECK (public.get_my_role() IN ('authority', 'admin'));

-- team_members: SELECT for authority, admin, and members themselves; writes for authority & admin
DROP POLICY IF EXISTS "Team members readable by staff or self" ON public.team_members;
CREATE POLICY "Team members readable by staff or self"
    ON public.team_members FOR SELECT
    TO authenticated
    USING (
        public.get_my_role() IN ('authority', 'admin')
        OR user_id = auth.uid()
    );

DROP POLICY IF EXISTS "Team members writable by authority and admin" ON public.team_members;
CREATE POLICY "Team members writable by authority and admin"
    ON public.team_members FOR ALL
    TO authenticated
    USING (public.get_my_role() IN ('authority', 'admin'))
    WITH CHECK (public.get_my_role() IN ('authority', 'admin'));

-- allocations: SELECT for authority, admin, allocated team volunteers, and incident reporter (read-only)
-- INSERT/UPDATE for authority and admin only (volunteers must go through SECURITY DEFINER function)
DROP POLICY IF EXISTS "Allocations readable by authorized users" ON public.allocations;
CREATE POLICY "Allocations readable by authorized users"
    ON public.allocations FOR SELECT
    TO authenticated
    USING (
        public.get_my_role() IN ('authority', 'admin')
        OR (
            public.get_my_role() = 'volunteer'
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
            )
        )
        OR EXISTS (
            SELECT 1 FROM public.incidents i
            WHERE i.id = allocations.incident_id
              AND i.reporter_id = auth.uid()
        )
    );

DROP POLICY IF EXISTS "Allocations insertable by authority and admin" ON public.allocations;
CREATE POLICY "Allocations insertable by authority and admin"
    ON public.allocations FOR INSERT
    TO authenticated
    WITH CHECK (public.get_my_role() IN ('authority', 'admin'));

DROP POLICY IF EXISTS "Allocations updatable by authority and admin" ON public.allocations;
CREATE POLICY "Allocations updatable by authority and admin"
    ON public.allocations FOR UPDATE
    TO authenticated
    USING (public.get_my_role() IN ('authority', 'admin'))
    WITH CHECK (public.get_my_role() IN ('authority', 'admin'));

-- allocation_events: SELECT mirrors allocations visibility; INSERT/UPDATE for authority & admin only
DROP POLICY IF EXISTS "Allocation events readable by authorized users" ON public.allocation_events;
CREATE POLICY "Allocation events readable by authorized users"
    ON public.allocation_events FOR SELECT
    TO authenticated
    USING (
        EXISTS (
            SELECT 1 FROM public.allocations a
            WHERE a.id = allocation_events.allocation_id
        )
    );

DROP POLICY IF EXISTS "Allocation events insertable by authority and admin" ON public.allocation_events;
CREATE POLICY "Allocation events insertable by authority and admin"
    ON public.allocation_events FOR INSERT
    TO authenticated
    WITH CHECK (public.get_my_role() IN ('authority', 'admin'));

-- 6. Transactional SECURITY DEFINER Functions

-- Internal helper to verify caller role safely inside SECURITY DEFINER functions
CREATE OR REPLACE FUNCTION public._assert_caller_role(allowed_roles user_role[])
RETURNS user_role
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_uid UUID;
    v_role user_role;
    v_pg_role TEXT;
BEGIN
    v_uid := auth.uid();
    IF v_uid IS NOT NULL THEN
        v_role := public.get_my_role();
        IF v_role IS NULL OR NOT (v_role = ANY(allowed_roles)) THEN
            RAISE EXCEPTION 'Forbidden: insufficient permissions for role %', COALESCE(v_role::text, 'unknown');
        END IF;
        RETURN v_role;
    END IF;

    v_pg_role := current_setting('role', true);
    IF v_pg_role IN ('service_role', 'postgres', 'supabase_admin') THEN
        RETURN 'admin'::user_role;
    END IF;

    RAISE EXCEPTION 'Unauthorized: authentication required';
END;
$$;

-- A) allocate_resource(allocation_id):
--    Atomically locks allocation + resource_stock (FOR UPDATE), checks stock, decrements stock,
--    marks approved, and writes allocation_events + audit_logs.
CREATE OR REPLACE FUNCTION public.allocate_resource(p_allocation_id UUID)
RETURNS public.allocations
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_alloc public.allocations%ROWTYPE;
    v_updated public.allocations%ROWTYPE;
    v_stock public.resource_stock%ROWTYPE;
    v_actor UUID;
BEGIN
    PERFORM public._assert_caller_role(ARRAY['authority'::user_role, 'admin'::user_role]);
    v_actor := auth.uid();

    SELECT * INTO v_alloc
    FROM public.allocations
    WHERE id = p_allocation_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Allocation not found';
    END IF;

    IF v_alloc.kind <> 'resource' THEN
        RAISE EXCEPTION 'Allocation % is not a resource allocation', p_allocation_id;
    END IF;

    IF v_alloc.status <> 'requested' THEN
        RAISE EXCEPTION 'Only requested allocations can be approved (current status: %)', v_alloc.status;
    END IF;

    SELECT * INTO v_stock
    FROM public.resource_stock
    WHERE resource_type_id = v_alloc.resource_type_id
      AND taluka_id = v_alloc.from_taluka_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Insufficient stock: no stock record found for the selected taluka (available: 0, requested: %)', v_alloc.quantity;
    END IF;

    IF v_stock.quantity_available < v_alloc.quantity THEN
        RAISE EXCEPTION 'Insufficient stock: requested %, available %', v_alloc.quantity, v_stock.quantity_available;
    END IF;

    UPDATE public.resource_stock
    SET quantity_available = quantity_available - v_alloc.quantity,
        updated_at = now()
    WHERE id = v_stock.id;

    UPDATE public.allocations
    SET status = 'approved',
        approved_by = COALESCE(v_actor, approved_by),
        updated_at = now()
    WHERE id = p_allocation_id
    RETURNING * INTO v_updated;

    INSERT INTO public.allocation_events (allocation_id, user_id, old_status, new_status, note)
    VALUES (
        p_allocation_id,
        v_actor,
        v_alloc.status,
        'approved',
        format('Approved and reserved %s unit(s) from stock', v_alloc.quantity)
    );

    INSERT INTO public.audit_logs (user_id, action, entity, entity_id, details)
    VALUES (
        v_actor,
        'allocation.approved',
        'allocation',
        p_allocation_id::text,
        jsonb_build_object(
            'kind', 'resource',
            'resource_type_id', v_alloc.resource_type_id,
            'from_taluka_id', v_alloc.from_taluka_id,
            'quantity', v_alloc.quantity,
            'before', jsonb_build_object(
                'status', v_alloc.status,
                'quantity_available', v_stock.quantity_available
            ),
            'after', jsonb_build_object(
                'status', 'approved',
                'quantity_available', v_stock.quantity_available - v_alloc.quantity
            )
        )
    );

    RETURN v_updated;
END;
$$;

-- B) assign_team(allocation_id):
--    Locks allocation + team (FOR UPDATE), deploys team, transitions requested -> approved (or approved -> dispatched),
--    and writes allocation_events + audit_logs.
CREATE OR REPLACE FUNCTION public.assign_team(p_allocation_id UUID)
RETURNS public.allocations
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_alloc public.allocations%ROWTYPE;
    v_updated public.allocations%ROWTYPE;
    v_team public.rescue_teams%ROWTYPE;
    v_new_status allocation_status;
    v_actor UUID;
BEGIN
    PERFORM public._assert_caller_role(ARRAY['authority'::user_role, 'admin'::user_role]);
    v_actor := auth.uid();

    SELECT * INTO v_alloc
    FROM public.allocations
    WHERE id = p_allocation_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Allocation not found';
    END IF;

    IF v_alloc.kind <> 'team' THEN
        RAISE EXCEPTION 'Allocation % is not a team allocation', p_allocation_id;
    END IF;

    IF v_alloc.status NOT IN ('requested', 'approved') THEN
        RAISE EXCEPTION 'Cannot assign team for allocation in status %', v_alloc.status;
    END IF;

    SELECT * INTO v_team
    FROM public.rescue_teams
    WHERE id = v_alloc.team_id
    FOR UPDATE;

    IF NOT FOUND OR NOT v_team.is_active THEN
        RAISE EXCEPTION 'Rescue team not found or inactive';
    END IF;

    IF v_alloc.status = 'requested' AND v_team.status <> 'available' THEN
        RAISE EXCEPTION 'Rescue team "%" is currently % and cannot be assigned', v_team.name, v_team.status;
    END IF;

    v_new_status := CASE WHEN v_alloc.status = 'requested' THEN 'approved'::allocation_status ELSE 'dispatched'::allocation_status END;

    UPDATE public.rescue_teams
    SET status = 'deployed',
        updated_at = now()
    WHERE id = v_team.id;

    UPDATE public.allocations
    SET status = v_new_status,
        approved_by = COALESCE(approved_by, v_actor),
        updated_at = now()
    WHERE id = p_allocation_id
    RETURNING * INTO v_updated;

    INSERT INTO public.allocation_events (allocation_id, user_id, old_status, new_status, note)
    VALUES (
        p_allocation_id,
        v_actor,
        v_alloc.status,
        v_new_status,
        format('Team "%s" assigned and marked deployed', v_team.name)
    );

    INSERT INTO public.audit_logs (user_id, action, entity, entity_id, details)
    VALUES (
        v_actor,
        CASE WHEN v_new_status = 'approved' THEN 'allocation.approved' ELSE 'allocation.dispatched' END,
        'allocation',
        p_allocation_id::text,
        jsonb_build_object(
            'kind', 'team',
            'team_id', v_team.id,
            'before', jsonb_build_object('status', v_alloc.status, 'team_status', v_team.status),
            'after', jsonb_build_object('status', v_new_status, 'team_status', 'deployed')
        )
    );

    RETURN v_updated;
END;
$$;

-- C) adjust_shelter_occupancy(shelter_id, delta, note, allocation_id):
--    Atomically updates current_occupancy respecting [0, capacity] and writes audit_logs
--    (plus allocation_events when linked to an allocation).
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
    PERFORM public._assert_caller_role(ARRAY['authority'::user_role, 'admin'::user_role]);
    v_actor := auth.uid();

    IF p_delta = 0 THEN
        RAISE EXCEPTION 'Occupancy delta must be non-zero';
    END IF;

    SELECT * INTO v_shelter
    FROM public.shelters
    WHERE id = p_shelter_id
    FOR UPDATE;

    IF NOT FOUND OR NOT v_shelter.is_active THEN
        RAISE EXCEPTION 'Shelter not found or inactive';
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

-- D) cancel_allocation(allocation_id, note):
--    Cancels an allocation; if resource was approved/dispatched, returns stock atomically;
--    if team was approved/dispatched, returns team to available; if shelter had reserved quantity, returns beds.
CREATE OR REPLACE FUNCTION public.cancel_allocation(
    p_allocation_id UUID,
    p_note TEXT DEFAULT NULL
)
RETURNS public.allocations
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_alloc public.allocations%ROWTYPE;
    v_updated public.allocations%ROWTYPE;
    v_stock public.resource_stock%ROWTYPE;
    v_team public.rescue_teams%ROWTYPE;
    v_shelter public.shelters%ROWTYPE;
    v_actor UUID;
    v_before JSONB;
    v_after JSONB;
BEGIN
    PERFORM public._assert_caller_role(ARRAY['authority'::user_role, 'admin'::user_role]);
    v_actor := auth.uid();

    SELECT * INTO v_alloc
    FROM public.allocations
    WHERE id = p_allocation_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Allocation not found';
    END IF;

    IF v_alloc.status IN ('delivered', 'cancelled') THEN
        RAISE EXCEPTION 'Cannot cancel allocation in status %', v_alloc.status;
    END IF;

    v_before := jsonb_build_object('status', v_alloc.status);
    v_after := jsonb_build_object('status', 'cancelled');

    IF v_alloc.kind = 'resource' AND v_alloc.status IN ('approved', 'dispatched') THEN
        SELECT * INTO v_stock
        FROM public.resource_stock
        WHERE resource_type_id = v_alloc.resource_type_id
          AND taluka_id = v_alloc.from_taluka_id
        FOR UPDATE;

        IF FOUND THEN
            UPDATE public.resource_stock
            SET quantity_available = quantity_available + v_alloc.quantity,
                updated_at = now()
            WHERE id = v_stock.id;

            v_before := v_before || jsonb_build_object('quantity_available', v_stock.quantity_available);
            v_after := v_after || jsonb_build_object('quantity_available', v_stock.quantity_available + v_alloc.quantity);
        END IF;
    ELSIF v_alloc.kind = 'team' AND v_alloc.status IN ('approved', 'dispatched') THEN
        SELECT * INTO v_team
        FROM public.rescue_teams
        WHERE id = v_alloc.team_id
        FOR UPDATE;

        IF FOUND THEN
            UPDATE public.rescue_teams
            SET status = 'available',
                updated_at = now()
            WHERE id = v_team.id;

            v_before := v_before || jsonb_build_object('team_status', v_team.status);
            v_after := v_after || jsonb_build_object('team_status', 'available');
        END IF;
    ELSIF v_alloc.kind = 'shelter' AND v_alloc.status IN ('approved', 'dispatched') AND v_alloc.quantity IS NOT NULL THEN
        SELECT * INTO v_shelter
        FROM public.shelters
        WHERE id = v_alloc.shelter_id
        FOR UPDATE;

        IF FOUND THEN
            UPDATE public.shelters
            SET current_occupancy = GREATEST(0, current_occupancy - v_alloc.quantity)
            WHERE id = v_shelter.id;

            v_before := v_before || jsonb_build_object('shelter_occupancy', v_shelter.current_occupancy);
            v_after := v_after || jsonb_build_object('shelter_occupancy', GREATEST(0, v_shelter.current_occupancy - v_alloc.quantity));
        END IF;
    END IF;

    UPDATE public.allocations
    SET status = 'cancelled',
        updated_at = now()
    WHERE id = p_allocation_id
    RETURNING * INTO v_updated;

    INSERT INTO public.allocation_events (allocation_id, user_id, old_status, new_status, note)
    VALUES (
        p_allocation_id,
        v_actor,
        v_alloc.status,
        'cancelled',
        COALESCE(NULLIF(trim(p_note), ''), 'Allocation cancelled')
    );

    INSERT INTO public.audit_logs (user_id, action, entity, entity_id, details)
    VALUES (
        v_actor,
        'allocation.cancelled',
        'allocation',
        p_allocation_id::text,
        jsonb_build_object(
            'kind', v_alloc.kind,
            'note', p_note,
            'before', v_before,
            'after', v_after
        )
    );

    RETURN v_updated;
END;
$$;

-- E) advance_allocation_status(allocation_id, new_status, note):
--    Enforces role & status transition rules in the database:
--    - Volunteers: ONLY allocations assigned to their own team, ONLY forward (approved->dispatched, dispatched->delivered)
--    - Authority/Admin: full forward lifecycle (requested->approved->dispatched->delivered) or cancel
CREATE OR REPLACE FUNCTION public.advance_allocation_status(
    p_allocation_id UUID,
    p_new_status allocation_status,
    p_note TEXT DEFAULT NULL
)
RETURNS public.allocations
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_role user_role;
    v_actor UUID;
    v_alloc public.allocations%ROWTYPE;
    v_updated public.allocations%ROWTYPE;
    v_team public.rescue_teams%ROWTYPE;
    v_shelter public.shelters%ROWTYPE;
    v_is_member BOOLEAN := false;
    v_before JSONB;
    v_after JSONB;
BEGIN
    v_role := public._assert_caller_role(ARRAY['volunteer'::user_role, 'authority'::user_role, 'admin'::user_role]);
    v_actor := auth.uid();

    SELECT * INTO v_alloc
    FROM public.allocations
    WHERE id = p_allocation_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Allocation not found';
    END IF;

    -- Volunteer restrictions enforced strictly in DB
    IF v_role = 'volunteer' THEN
        IF v_alloc.team_id IS NULL THEN
            RAISE EXCEPTION 'Forbidden: volunteers can only update team allocations';
        END IF;

        SELECT EXISTS (
            SELECT 1 FROM public.team_members tm
            WHERE tm.team_id = v_alloc.team_id AND tm.user_id = v_actor
        ) OR EXISTS (
            SELECT 1 FROM public.rescue_teams rt
            WHERE rt.id = v_alloc.team_id AND rt.lead_user_id = v_actor
        ) INTO v_is_member;

        IF NOT v_is_member THEN
            RAISE EXCEPTION 'Forbidden: you are not a member of the assigned rescue team';
        END IF;

        IF NOT (
            (v_alloc.status = 'approved' AND p_new_status = 'dispatched')
            OR (v_alloc.status = 'dispatched' AND p_new_status = 'delivered')
        ) THEN
            RAISE EXCEPTION 'Forbidden: volunteers can only advance assigned tasks forward (approved -> dispatched -> delivered), not % -> %', v_alloc.status, p_new_status;
        END IF;
    END IF;

    -- Delegate special lifecycle transitions to dedicated atomic functions
    IF p_new_status = 'cancelled' THEN
        RETURN public.cancel_allocation(p_allocation_id, p_note);
    END IF;

    IF v_alloc.status = 'requested' AND p_new_status = 'approved' THEN
        IF v_alloc.kind = 'resource' THEN
            RETURN public.allocate_resource(p_allocation_id);
        ELSIF v_alloc.kind = 'team' THEN
            RETURN public.assign_team(p_allocation_id);
        ELSIF v_alloc.kind = 'shelter' THEN
            SELECT * INTO v_shelter
            FROM public.shelters
            WHERE id = v_alloc.shelter_id
            FOR UPDATE;

            IF NOT FOUND OR NOT v_shelter.is_active THEN
                RAISE EXCEPTION 'Shelter not found or inactive';
            END IF;

            IF v_shelter.status = 'closed' THEN
                RAISE EXCEPTION 'Cannot approve allocation for a closed shelter';
            END IF;

            IF v_alloc.quantity IS NOT NULL THEN
                IF v_shelter.current_occupancy + v_alloc.quantity > v_shelter.capacity THEN
                    RAISE EXCEPTION 'Shelter occupancy cannot exceed capacity % (current: %, requested: %)', v_shelter.capacity, v_shelter.current_occupancy, v_alloc.quantity;
                END IF;
                UPDATE public.shelters
                SET current_occupancy = current_occupancy + v_alloc.quantity
                WHERE id = v_shelter.id;
            ELSIF v_shelter.current_occupancy >= v_shelter.capacity THEN
                RAISE EXCEPTION 'Selected shelter is already at full capacity';
            END IF;

            UPDATE public.allocations
            SET status = 'approved',
                approved_by = COALESCE(v_actor, approved_by),
                updated_at = now()
            WHERE id = p_allocation_id
            RETURNING * INTO v_updated;

            INSERT INTO public.allocation_events (allocation_id, user_id, old_status, new_status, note)
            VALUES (
                p_allocation_id,
                v_actor,
                v_alloc.status,
                'approved',
                COALESCE(NULLIF(trim(p_note), ''), format('Shelter "%s" allocation approved', v_shelter.name))
            );

            INSERT INTO public.audit_logs (user_id, action, entity, entity_id, details)
            VALUES (
                v_actor,
                'allocation.approved',
                'allocation',
                p_allocation_id::text,
                jsonb_build_object(
                    'kind', 'shelter',
                    'shelter_id', v_shelter.id,
                    'before', jsonb_build_object('status', v_alloc.status, 'shelter_occupancy', v_shelter.current_occupancy),
                    'after', jsonb_build_object('status', 'approved', 'shelter_occupancy', v_shelter.current_occupancy + COALESCE(v_alloc.quantity, 0))
                )
            );

            RETURN v_updated;
        END IF;
    END IF;

    -- Forward transitions: approved -> dispatched, dispatched -> delivered
    IF NOT (
        (v_alloc.status = 'approved' AND p_new_status = 'dispatched')
        OR (v_alloc.status = 'dispatched' AND p_new_status = 'delivered')
    ) THEN
        RAISE EXCEPTION 'Invalid status transition from % to %', v_alloc.status, p_new_status;
    END IF;

    v_before := jsonb_build_object('status', v_alloc.status);
    v_after := jsonb_build_object('status', p_new_status);

    -- When a team allocation is delivered, release the team back to 'available'
    IF p_new_status = 'delivered' AND v_alloc.kind = 'team' AND v_alloc.team_id IS NOT NULL THEN
        SELECT * INTO v_team
        FROM public.rescue_teams
        WHERE id = v_alloc.team_id
        FOR UPDATE;

        IF FOUND THEN
            UPDATE public.rescue_teams
            SET status = 'available',
                updated_at = now()
            WHERE id = v_team.id;

            v_before := v_before || jsonb_build_object('team_status', v_team.status);
            v_after := v_after || jsonb_build_object('team_status', 'available');
        END IF;
    END IF;

    UPDATE public.allocations
    SET status = p_new_status,
        updated_at = now()
    WHERE id = p_allocation_id
    RETURNING * INTO v_updated;

    INSERT INTO public.allocation_events (allocation_id, user_id, old_status, new_status, note)
    VALUES (
        p_allocation_id,
        v_actor,
        v_alloc.status,
        p_new_status,
        COALESCE(NULLIF(trim(p_note), ''), format('Status updated from %s to %s', v_alloc.status, p_new_status))
    );

    INSERT INTO public.audit_logs (user_id, action, entity, entity_id, details)
    VALUES (
        v_actor,
        format('allocation.%s', p_new_status),
        'allocation',
        p_allocation_id::text,
        jsonb_build_object(
            'kind', v_alloc.kind,
            'actor_role', v_role,
            'note', p_note,
            'before', v_before,
            'after', v_after
        )
    );

    RETURN v_updated;
END;
$$;

REVOKE ALL ON FUNCTION public._assert_caller_role(user_role[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.allocate_resource(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.assign_team(UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.cancel_allocation(UUID, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.adjust_shelter_occupancy(UUID, INT, TEXT, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.advance_allocation_status(UUID, allocation_status, TEXT) TO authenticated;
