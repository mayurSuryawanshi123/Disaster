-- ==============================================================================
-- DisasterOps Extended Staff Role Enum Migration (Split for Postgres Commit Rule)
-- File: supabase/migrations/010a_role_enum.sql
-- Must run BEFORE 010_roles_permissions.sql outside an explicit transaction block
-- so new enum values are committed before they are referenced.
-- ==============================================================================

ALTER TYPE public.user_role ADD VALUE IF NOT EXISTS 'officer';
ALTER TYPE public.user_role ADD VALUE IF NOT EXISTS 'shelter_manager';
ALTER TYPE public.user_role ADD VALUE IF NOT EXISTS 'rescue_manager';
