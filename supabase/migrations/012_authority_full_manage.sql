-- ==============================================================================
-- DisasterOps: Grant Authority Full Operational Check & Manage Permissions
-- File: supabase/migrations/012_authority_full_manage.sql
-- Grants `audit.view` and `predictions.run` to `authority` so Authority can inspect
-- all logs/runs and trigger predictions alongside managing staff, incidents,
-- alerts, shelters, stock, teams, allocations, and tasks.
-- Admin-only safety guards (`MAKE ADMIN`, phone reveal, `/admin` sim) remain intact.
-- ==============================================================================

INSERT INTO public.role_permissions (role, permission) VALUES
    ('authority', 'audit.view'),
    ('authority', 'predictions.run')
ON CONFLICT (role, permission) DO NOTHING;
