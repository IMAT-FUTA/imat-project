-- ========================================================
-- Migration: add 'secretary', 'financial_secretary',
-- 'hse_officer' and 'member' roles
-- Date: 2026-11-29
-- Target: live Supabase project tgbfpzdidorqpkwnogjh
-- (also mirrored in supabase_schema.sql for fresh installs)
--
-- Why: the /apply "Position(s) of Interest" list offered
-- Secretary, Financial Secretary, HSE Officer and General
-- Member, but none of those existed as a platform role, so
-- they could not be assigned on approval. 'member' is the
-- lowest member role (below works_dept); 'applicant' stays
-- last as the pre-membership state.
--
-- Safe to run once; rerunning is harmless (all steps guarded).
-- No existing rows are touched.
-- ========================================================

-- Widen users.role CHECK to include the four new roles.
-- The role CHECK in supabase_schema.sql is inline/unnamed, so on the live
-- database Postgres auto-named it users_role_check. Rather than assuming
-- that name, drop whichever CHECK on users.role exists (matched by
-- definition), then add the named constraint with the full role list.
DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.users'::regclass
      AND contype = 'c'
      AND (conname = 'users_role_check' OR pg_get_constraintdef(oid) ILIKE '%role%')
  LOOP
    EXECUTE format('ALTER TABLE public.users DROP CONSTRAINT %I', r.conname);
  END LOOP;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'users_role_check'
      AND conrelid = 'public.users'::regclass
  ) THEN
    ALTER TABLE public.users
    ADD CONSTRAINT users_role_check
    CHECK (role IN ('applicant', 'field_officer', 'documentation_officer', 'advocacy_officer', 'technical_officer', 'president', 'vice_president', 'faculty_advisor', 'works_dept', 'admin', 'owner', 'secretary', 'financial_secretary', 'hse_officer', 'member'));
  END IF;
END $$;
