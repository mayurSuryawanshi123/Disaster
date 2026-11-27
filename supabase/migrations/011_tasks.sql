-- ==============================================================================
-- DisasterOps Task Assignment, Workflow State Machine & Notifications Migration
-- File: supabase/migrations/011_tasks.sql
-- Depends on: 001_auth.sql .. 010_roles_permissions.sql
-- ==============================================================================

-- 1. Domain Enums
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'task_type') THEN
        CREATE TYPE public.task_type AS ENUM (
            'verification',
            'shelter_ops',
            'rescue',
            'supply_delivery',
            'medical',
            'logistics',6
            'other'
        );
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'task_priority') THEN
        CREATE TYPE public.task_priority AS ENUM ('low', 'normal', 'high', 'urgent');
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'task_status') THEN
        CREATE TYPE public.task_status AS ENUM (
            'open',
            'assigned',
            'accepted',
            'in_progress',
            'blocked',
            'done',
            'cancelled'
        );
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'task_event_kind') THEN
        CREATE TYPE public.task_event_kind AS ENUM (
            'created',
            'assigned',
            'status_change',
            'comment'
        );
    END IF;
END$$;

-- 2. Tasks & Task Events Tables
CREATE TABLE IF NOT EXISTS public.tasks (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    title TEXT NOT NULL CHECK (char_length(trim(title)) >= 3 AND char_length(title) <= 200),
    description TEXT NOT NULL DEFAULT '' CHECK (char_length(description) <= 1000),
    type public.task_type NOT NULL DEFAULT 'other',
    priority public.task_priority NOT NULL DEFAULT 'normal',
    status public.task_status NOT NULL DEFAULT 'open',
    incident_id UUID REFERENCES public.incidents(id) ON DELETE SET NULL,
    shelter_id UUID REFERENCES public.shelters(id) ON DELETE SET NULL,
    allocation_id UUID REFERENCES public.allocations(id) ON DELETE SET NULL,
    taluka_id UUID NOT NULL REFERENCES public.talukas(id) ON DELETE RESTRICT,
    assigned_to UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    assigned_team UUID REFERENCES public.rescue_teams(id) ON DELETE SET NULL,
    created_by UUID NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
    due_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    completed_at TIMESTAMPTZ,
    blocked_reason TEXT
);

DROP TRIGGER IF EXISTS trg_tasks_updated_at ON public.tasks;
CREATE TRIGGER trg_tasks_updated_at
    BEFORE UPDATE ON public.tasks
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.task_events (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    task_id UUID NOT NULL REFERENCES public.tasks(id) ON DELETE CASCADE,
    user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    kind public.task_event_kind NOT NULL,
    old_status public.task_status,
    new_status public.task_status,
    note TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Link task notifications cleanly
ALTER TABLE public.notifications
    ADD COLUMN IF NOT EXISTS task_id UUID REFERENCES public.tasks(id) ON DELETE CASCADE;

-- Indexes
CREATE INDEX IF NOT EXISTS idx_tasks_status_priority_created ON public.tasks (status, priority, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_tasks_assigned_to_status ON public.tasks (assigned_to, status);
CREATE INDEX IF NOT EXISTS idx_tasks_assigned_team_status ON public.tasks (assigned_team, status);
CREATE INDEX IF NOT EXISTS idx_tasks_taluka_status ON public.tasks (taluka_id, status);
CREATE INDEX IF NOT EXISTS idx_tasks_incident ON public.tasks (incident_id);
CREATE INDEX IF NOT EXISTS idx_tasks_shelter ON public.tasks (shelter_id);
CREATE INDEX IF NOT EXISTS idx_tasks_allocation ON public.tasks (allocation_id);
CREATE INDEX IF NOT EXISTS idx_tasks_created_by ON public.tasks (created_by);
CREATE INDEX IF NOT EXISTS idx_task_events_task_created ON public.task_events (task_id, created_at ASC);
CREATE INDEX IF NOT EXISTS idx_notifications_task ON public.notifications (task_id);

-- 3. Row-Level Security (Strict SELECT, NO direct client INSERT/UPDATE/DELETE)
ALTER TABLE public.tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.task_events ENABLE ROW LEVEL SECURITY;

REVOKE INSERT, UPDATE, DELETE ON public.tasks FROM anon, authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.task_events FROM anon, authenticated;
GRANT SELECT ON public.tasks TO authenticated;
GRANT SELECT ON public.task_events TO authenticated;

CREATE OR REPLACE FUNCTION public._is_task_assignee(p_task public.tasks, p_uid UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT (
        p_task.assigned_to = p_uid
        OR (
            p_task.assigned_team IS NOT NULL
            AND (
                EXISTS (
                    SELECT 1 FROM public.team_members tm
                    WHERE tm.team_id = p_task.assigned_team AND tm.user_id = p_uid
                )
                OR EXISTS (
                    SELECT 1 FROM public.rescue_teams rt
                    WHERE rt.id = p_task.assigned_team AND rt.lead_user_id = p_uid
                )
            )
        )
    );

$$;

DROP POLICY IF EXISTS "Tasks readable by creators, assignees, and scoped managers" ON public.tasks;

CREATE POLICY "Tasks readable by creators, assignees, and scoped managers"
    ON public.tasks FOR SELECT
    TO authenticated
    USING (
        public.is_account_active()
        AND (
            public.get_my_role() = 'admin'::public.user_role
            OR created_by = auth.uid()
            OR public._is_task_assignee(tasks, auth.uid())
            OR (
                public.has_permission('tasks.view_all')
                AND public.in_scope_taluka(taluka_id)
            )
            OR (
                shelter_id IS NOT NULL
                AND public.has_permission('shelters.manage')
                AND public.in_scope_shelter(shelter_id)
            )
            OR (
                assigned_team IS NOT NULL
                AND public.has_permission('teams.manage')
                AND public.in_scope_team(assigned_team)
            )
        )
    );

DROP POLICY IF EXISTS "Task events readable when parent task is readable" ON public.task_events;

CREATE POLICY "Task events readable when parent task is readable" ON public.task_events FOR
SELECT TO authenticated USING (
        EXISTS (
            SELECT 1
            FROM public.tasks t
            WHERE
                t.id = task_events.task_id
        )
    );

-- 4. Notification & Assignee Pool Helpers

CREATE OR REPLACE FUNCTION public._notify_user_in_app(
    p_user_id UUID,
    p_task_id UUID,
    p_title TEXT,
    p_body TEXT,
    p_link TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_lang TEXT := 'mr';
BEGIN
    IF p_user_id IS NULL THEN
        RETURN;
    END IF;
    SELECT COALESCE(preferred_language, 'mr') INTO v_lang
    FROM public.profiles
    WHERE id = p_user_id;

    INSERT INTO public.notifications (
        alert_id,
        task_id,
        user_id,
        channel,
        language,
        status,
        kind,
        title,
        body,
        link_href
    )
    VALUES (
        NULL,
        p_task_id,
        p_user_id,
        'in_app',
        CASE WHEN v_lang IN ('mr', 'en') THEN v_lang ELSE 'mr' END,
        'sent',
        'task',
        p_title,
        p_body,
        p_link
    );
END;
$$;

CREATE OR REPLACE FUNCTION public._notify_task_assignees(
    p_task public.tasks,
    p_title TEXT,
    p_body TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_member_id UUID;
    v_lead_id UUID;
    v_link TEXT;
BEGIN
    v_link := '/dashboard/tasks/' || p_task.id::text;
    IF p_task.assigned_to IS NOT NULL THEN
        PERFORM public._notify_user_in_app(p_task.assigned_to, p_task.id, p_title, p_body, v_link);
    END IF;
    IF p_task.assigned_team IS NOT NULL THEN
        SELECT lead_user_id INTO v_lead_id
        FROM public.rescue_teams
        WHERE id = p_task.assigned_team;
        IF v_lead_id IS NOT NULL AND v_lead_id IS DISTINCT FROM p_task.assigned_to THEN
            PERFORM public._notify_user_in_app(v_lead_id, p_task.id, p_title, p_body, v_link);
        END IF;
        FOR v_member_id IN
            SELECT tm.user_id FROM public.team_members tm WHERE tm.team_id = p_task.assigned_team
        LOOP
            IF v_member_id IS DISTINCT FROM p_task.assigned_to AND v_member_id IS DISTINCT FROM v_lead_id THEN
                PERFORM public._notify_user_in_app(v_member_id, p_task.id, p_title, p_body, v_link);
            END IF;
        END LOOP;
    END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public._validate_assignee_pool(
    p_user_id UUID,
    p_taluka_id UUID
)
RETURNS VOID
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_target public.profiles%ROWTYPE;
    v_task_district UUID;
    v_user_district UUID;
    v_in_district_scope BOOLEAN := false;
BEGIN
    SELECT * INTO v_target
    FROM public.profiles
    WHERE id = p_user_id;

    IF NOT FOUND OR NOT COALESCE(v_target.is_active, false) THEN
        RAISE EXCEPTION 'Assignee user does not exist or is suspended';
    END IF;

    IF v_target.role NOT IN (
        'volunteer'::public.user_role,
        'shelter_manager'::public.user_role,
        'rescue_manager'::public.user_role,
        'officer'::public.user_role,
        'authority'::public.user_role
    ) THEN
        RAISE EXCEPTION 'Forbidden: assignee role (%) is not in an assignable responder/manager pool', v_target.role;
    END IF;

    SELECT district_id INTO v_task_district FROM public.talukas WHERE id = p_taluka_id;

    IF v_target.taluka_id IS NOT NULL THEN
        SELECT district_id INTO v_user_district FROM public.talukas WHERE id = v_target.taluka_id;
        IF v_user_district = v_task_district THEN
            v_in_district_scope := true;
        END IF;
    END IF;

    IF NOT v_in_district_scope THEN
        SELECT EXISTS (
            SELECT 1
            FROM public.staff_scopes ss
            LEFT JOIN public.talukas t ON t.id = ss.taluka_id
            LEFT JOIN public.shelters s ON s.id = ss.shelter_id
            LEFT JOIN public.talukas st ON st.id = s.taluka_id
            LEFT JOIN public.rescue_teams rt ON rt.id = ss.team_id
            LEFT JOIN public.talukas rtt ON rtt.id = rt.taluka_id
            WHERE ss.user_id = p_user_id
              AND (
                  ss.district_id = v_task_district
                  OR t.district_id = v_task_district
                  OR st.district_id = v_task_district
                  OR rtt.district_id = v_task_district
              )
        ) INTO v_in_district_scope;
    END IF;

    IF NOT v_in_district_scope THEN
        RAISE EXCEPTION 'Forbidden: assignee belongs to a different district scope';
    END IF;
END;
$$;

-- 5. Workflow-Enforced SECURITY DEFINER Task Functions

CREATE OR REPLACE FUNCTION public.create_task_guarded(
    p_title TEXT,
    p_description TEXT,
    p_type public.task_type,
    p_priority public.task_priority,
    p_taluka_id UUID,
    p_incident_id UUID DEFAULT NULL,
    p_shelter_id UUID DEFAULT NULL,
    p_allocation_id UUID DEFAULT NULL,
    p_assigned_to UUID DEFAULT NULL,
    p_assigned_team UUID DEFAULT NULL,
    p_due_at TIMESTAMPTZ DEFAULT NULL
)
RETURNS public.tasks
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_role public.user_role;
    v_init_status public.task_status;
    v_task public.tasks%ROWTYPE;
BEGIN
    IF v_uid IS NULL OR NOT public.has_permission('tasks.create') THEN
        RAISE EXCEPTION 'Forbidden: tasks.create permission required';
    END IF;

    v_role := public.get_my_role();

    IF NOT public.in_scope_taluka(p_taluka_id) THEN
        RAISE EXCEPTION 'Forbidden: target taluka is outside your assigned scope';
    END IF;

    -- Role-specific task constraints
    IF v_role = 'shelter_manager'::public.user_role THEN
        IF p_type NOT IN ('shelter_ops'::public.task_type, 'supply_delivery'::public.task_type) THEN
            RAISE EXCEPTION 'Forbidden: shelter managers can create only shelter_ops or supply_delivery tasks';
        END IF;
        IF p_shelter_id IS NULL OR NOT public.in_scope_shelter(p_shelter_id) THEN
            RAISE EXCEPTION 'Forbidden: shelter managers can only create tasks for their assigned shelters';
        END IF;
    ELSIF v_role = 'rescue_manager'::public.user_role THEN
        IF p_type NOT IN ('rescue'::public.task_type, 'medical'::public.task_type) THEN
            RAISE EXCEPTION 'Forbidden: rescue managers can create only rescue or medical tasks';
        END IF;
        IF p_assigned_team IS NULL OR NOT public.in_scope_team(p_assigned_team) THEN
            RAISE EXCEPTION 'Forbidden: rescue managers can only create tasks for their assigned teams';
        END IF;
    END IF;

    IF p_shelter_id IS NOT NULL AND NOT public.in_scope_shelter(p_shelter_id) THEN
        RAISE EXCEPTION 'Forbidden: selected shelter is outside your scope';
    END IF;

    IF p_assigned_team IS NOT NULL THEN
        IF NOT (public.has_permission('tasks.assign') OR public.has_permission('teams.assign')) THEN
            RAISE EXCEPTION 'Forbidden: assignment permission required to assign a team';
        END IF;
        IF NOT public.in_scope_team(p_assigned_team) THEN
            RAISE EXCEPTION 'Forbidden: selected team is outside your scope';
        END IF;
    END IF;

    IF p_assigned_to IS NOT NULL THEN
        IF NOT (
            public.has_permission('tasks.assign')
            OR (v_role = 'rescue_manager'::public.user_role AND p_assigned_team IS NOT NULL)
            OR (v_role = 'shelter_manager'::public.user_role AND p_shelter_id IS NOT NULL)
        ) THEN
            RAISE EXCEPTION 'Forbidden: tasks.assign permission required to assign a user';
        END IF;
        PERFORM public._validate_assignee_pool(p_assigned_to, p_taluka_id);
    END IF;

    v_init_status := CASE
        WHEN p_assigned_to IS NOT NULL OR p_assigned_team IS NOT NULL THEN 'assigned'::public.task_status
        ELSE 'open'::public.task_status
    END;

    INSERT INTO public.tasks (
        title,
        description,
        type,
        priority,
        status,
        incident_id,
        shelter_id,
        allocation_id,
        taluka_id,
        assigned_to,
        assigned_team,
        created_by,
        due_at
    )
    VALUES (
        trim(p_title),
        COALESCE(trim(p_description), ''),
        p_type,
        p_priority,
        v_init_status,
        p_incident_id,
        p_shelter_id,
        p_allocation_id,
        p_taluka_id,
        p_assigned_to,
        p_assigned_team,
        v_uid,
        p_due_at
    )
    RETURNING * INTO v_task;

    INSERT INTO public.task_events (task_id, user_id, kind, old_status, new_status, note)
    VALUES (
        v_task.id,
        v_uid,
        'created',
        NULL,
        v_task.status,
        format('Task created (%s, priority: %s)', v_task.type, v_task.priority)
    );

    IF v_task.status = 'assigned' THEN
        INSERT INTO public.task_events (task_id, user_id, kind, old_status, new_status, note)
        VALUES (
            v_task.id,
            v_uid,
            'assigned',
            'open',
            'assigned',
            'Assigned at task creation'
        );

        PERFORM public._notify_task_assignees(
            v_task,
            'New task assigned: ' || v_task.title,
            format('Priority: %s. Open My Tasks to accept and start.', v_task.priority)
        );
    END IF;

    INSERT INTO public.audit_logs (user_id, action, entity, entity_id, details)
    VALUES (
        v_uid,
        'task.created',
        'task',
        v_task.id::text,
        jsonb_build_object(
            'title', v_task.title,
            'type', v_task.type,
            'priority', v_task.priority,
            'status', v_task.status,
            'taluka_id', v_task.taluka_id,
            'assigned_to', v_task.assigned_to,
            'assigned_team', v_task.assigned_team
        )
    );

    RETURN v_task;
END;
$$;

CREATE OR REPLACE FUNCTION public.assign_task_guarded(
    p_task_id UUID,
    p_assigned_to UUID DEFAULT NULL,
    p_assigned_team UUID DEFAULT NULL,
    p_note TEXT DEFAULT NULL
)
RETURNS public.tasks
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_role public.user_role;
    v_task public.tasks%ROWTYPE;
    v_updated public.tasks%ROWTYPE;
    v_old_assignee UUID;
    v_new_status public.task_status;
BEGIN
    IF v_uid IS NULL OR NOT public.is_account_active() THEN
        RAISE EXCEPTION 'Unauthorized';
    END IF;

    v_role := public.get_my_role();

    SELECT * INTO v_task
    FROM public.tasks
    WHERE id = p_task_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Task not found';
    END IF;

    IF v_task.status IN ('done', 'cancelled') THEN
        RAISE EXCEPTION 'Cannot reassign a % task', v_task.status;
    END IF;

    IF NOT (
        public.has_permission('tasks.assign')
        OR public.has_permission('teams.assign')
    ) THEN
        RAISE EXCEPTION 'Forbidden: tasks.assign or teams.assign permission required';
    END IF;

    IF NOT public.in_scope_taluka(v_task.taluka_id) THEN
        RAISE EXCEPTION 'Forbidden: task is outside your assigned scope';
    END IF;

    IF v_role = 'rescue_manager'::public.user_role THEN
        IF v_task.assigned_team IS NOT NULL AND NOT public.in_scope_team(v_task.assigned_team) THEN
            RAISE EXCEPTION 'Forbidden: rescue manager can only assign within own teams';
        END IF;
    END IF;

    IF p_assigned_to IS NULL AND p_assigned_team IS NULL THEN
        RAISE EXCEPTION 'Select a user or a rescue team to assign';
    END IF;

    IF p_assigned_to IS NOT NULL THEN
        PERFORM public._validate_assignee_pool(p_assigned_to, v_task.taluka_id);
    END IF;

    IF p_assigned_team IS NOT NULL AND NOT public.in_scope_team(p_assigned_team) THEN
        RAISE EXCEPTION 'Forbidden: selected rescue team is outside your scope';
    END IF;

    v_old_assignee := v_task.assigned_to;
    v_new_status := CASE
        WHEN v_task.status = 'open' THEN 'assigned'::public.task_status
        WHEN v_old_assignee IS DISTINCT FROM p_assigned_to OR v_task.assigned_team IS DISTINCT FROM p_assigned_team THEN 'assigned'::public.task_status
        ELSE v_task.status
    END;

    UPDATE public.tasks
    SET assigned_to = p_assigned_to,
        assigned_team = p_assigned_team,
        status = v_new_status,
        blocked_reason = CASE WHEN v_new_status = 'assigned' THEN NULL ELSE blocked_reason END
    WHERE id = p_task_id
    RETURNING * INTO v_updated;

    INSERT INTO public.task_events (task_id, user_id, kind, old_status, new_status, note)
    VALUES (
        p_task_id,
        v_uid,
        'assigned',
        v_task.status,
        v_updated.status,
        COALESCE(NULLIF(trim(p_note), ''), 'Task assigned / reassigned')
    );

    PERFORM public._notify_task_assignees(
        v_updated,
        CASE WHEN v_old_assignee IS NULL AND v_task.assigned_team IS NULL THEN 'Task assigned: ' ELSE 'Task reassigned: ' END || v_updated.title,
        COALESCE(NULLIF(trim(p_note), ''), 'Check task details in My Tasks.')
    );

    INSERT INTO public.audit_logs (user_id, action, entity, entity_id, details)
    VALUES (
        v_uid,
        'task.assigned',
        'task',
        p_task_id::text,
        jsonb_build_object(
            'before', jsonb_build_object('assigned_to', v_task.assigned_to, 'assigned_team', v_task.assigned_team, 'status', v_task.status),
            'after', jsonb_build_object('assigned_to', v_updated.assigned_to, 'assigned_team', v_updated.assigned_team, 'status', v_updated.status),
            'note', p_note
        )
    );

    RETURN v_updated;
END;
$$;

CREATE OR REPLACE FUNCTION public.transition_task_status_guarded(
    p_task_id UUID,
    p_new_status public.task_status,
    p_note TEXT DEFAULT NULL
)
RETURNS public.tasks
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_role public.user_role;
    v_task public.tasks%ROWTYPE;
    v_updated public.tasks%ROWTYPE;
    v_is_assignee BOOLEAN := false;
    v_can_cancel BOOLEAN := false;
    v_clean_note TEXT := NULLIF(trim(COALESCE(p_note, '')), '');
BEGIN
    IF v_uid IS NULL OR NOT public.is_account_active() THEN
        RAISE EXCEPTION 'Unauthorized';
    END IF;

    v_role := public.get_my_role();

    SELECT * INTO v_task
    FROM public.tasks
    WHERE id = p_task_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Task not found';
    END IF;

    IF v_task.status IN ('done', 'cancelled') THEN
        RAISE EXCEPTION 'Task is already % and cannot change status', v_task.status;
    END IF;

    v_is_assignee := public._is_task_assignee(v_task, v_uid);
    v_can_cancel := (
        v_task.created_by = v_uid
        OR (
            v_role IN ('admin'::public.user_role, 'authority'::public.user_role, 'officer'::public.user_role)
            AND public.in_scope_taluka(v_task.taluka_id)
        )
    );

    IF p_new_status = 'cancelled' THEN
        IF NOT v_can_cancel THEN
            RAISE EXCEPTION 'Forbidden: only task creator or scoped officer/authority/admin can cancel tasks';
        END IF;
    ELSE
        IF NOT v_is_assignee THEN
            RAISE EXCEPTION 'Forbidden: only the assigned user or team member can advance task workflow';
        END IF;

        -- Strict forward state machine (no backward moves or skipping steps)
        IF NOT (
            (v_task.status = 'assigned' AND p_new_status = 'accepted')
            OR (v_task.status = 'accepted' AND p_new_status = 'in_progress')
            OR (v_task.status = 'in_progress' AND p_new_status = 'done')
            OR (v_task.status = 'blocked' AND p_new_status = 'in_progress')
            OR (v_task.status IN ('assigned', 'accepted', 'in_progress') AND p_new_status = 'blocked')
        ) THEN
            RAISE EXCEPTION 'Invalid workflow transition: % -> % is not permitted', v_task.status, p_new_status;
        END IF;

        IF p_new_status = 'blocked' AND v_clean_note IS NULL THEN
            RAISE EXCEPTION 'A blocked reason is required when marking a task as blocked';
        END IF;
    END IF;

    UPDATE public.tasks
    SET status = p_new_status,
        blocked_reason = CASE
            WHEN p_new_status = 'blocked' THEN v_clean_note
            WHEN p_new_status = 'in_progress' THEN NULL
            ELSE blocked_reason
        END,
        completed_at = CASE
            WHEN p_new_status = 'done' THEN now()
            ELSE completed_at
        END
    WHERE id = p_task_id
    RETURNING * INTO v_updated;

    INSERT INTO public.task_events (task_id, user_id, kind, old_status, new_status, note)
    VALUES (
        p_task_id,
        v_uid,
        'status_change',
        v_task.status,
        p_new_status,
        v_clean_note
    );

    -- Notify creator on done / blocked; notify assignees on cancel
    IF p_new_status IN ('done', 'blocked') AND v_task.created_by IS DISTINCT FROM v_uid THEN
        PERFORM public._notify_user_in_app(
            v_task.created_by,
            p_task_id,
            format('Task %s: %s', p_new_status, v_updated.title),
            COALESCE(v_clean_note, format('Status updated to %s.', p_new_status)),
            '/dashboard/tasks/' || p_task_id::text
        );
    ELSIF p_new_status = 'cancelled' THEN
        PERFORM public._notify_task_assignees(
            v_updated,
            'Task cancelled: ' || v_updated.title,
            COALESCE(v_clean_note, 'This task was cancelled.')
        );
    END IF;

    INSERT INTO public.audit_logs (user_id, action, entity, entity_id, details)
    VALUES (
        v_uid,
        'task.status_changed',
        'task',
        p_task_id::text,
        jsonb_build_object(
            'before', jsonb_build_object('status', v_task.status),
            'after', jsonb_build_object('status', p_new_status),
            'note', v_clean_note
        )
    );

    RETURN v_updated;
END;
$$;

CREATE OR REPLACE FUNCTION public.add_task_comment_guarded(
    p_task_id UUID,
    p_note TEXT
)
RETURNS public.task_events
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_task public.tasks%ROWTYPE;
    v_event public.task_events%ROWTYPE;
    v_clean_note TEXT := NULLIF(trim(COALESCE(p_note, '')), '');
BEGIN
    IF v_uid IS NULL OR NOT public.is_account_active() THEN
        RAISE EXCEPTION 'Unauthorized';
    END IF;
    IF v_clean_note IS NULL OR char_length(v_clean_note) > 1000 THEN
        RAISE EXCEPTION 'Comment must be between 1 and 1000 characters';
    END IF;

    SELECT * INTO v_task FROM public.tasks WHERE id = p_task_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Task not found';
    END IF;

    IF NOT (
        public.get_my_role() = 'admin'::public.user_role
        OR v_task.created_by = v_uid
        OR public._is_task_assignee(v_task, v_uid)
        OR (public.has_permission('tasks.view_all') AND public.in_scope_taluka(v_task.taluka_id))
    ) THEN
        RAISE EXCEPTION 'Forbidden: you do not have access to comment on this task';
    END IF;

    INSERT INTO public.task_events (task_id, user_id, kind, old_status, new_status, note)
    VALUES (p_task_id, v_uid, 'comment', v_task.status, v_task.status, v_clean_note)
    RETURNING * INTO v_event;

    RETURN v_event;
END;
$$;