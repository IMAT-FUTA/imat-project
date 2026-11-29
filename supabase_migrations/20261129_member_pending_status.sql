-- ========================================================
-- Migration: add 'pending' to users.status
-- Date: 2026-11-29
-- Target: live Supabase project tgbfpzdidorqpkwnogjh
-- (also mirrored in supabase_schema.sql for fresh installs)
--
-- Why: a member is only confirmed once they have set their
-- password. On accept (and on direct invite) the member row
-- is created with status 'pending'; the set-password flow
-- flips it to 'active' via POST /api/auth/confirm-member.
-- Pending members are not counted in "Active Members"
-- (which already counts only status = 'active') and cannot
-- sign in until confirmed.
--
-- Safe to run once; rerunning is harmless (all steps guarded).
-- No existing rows are touched: the owner, Ayomide and
-- Chiamaka have all set their passwords already.
-- ========================================================

-- Widen users.status CHECK to include 'pending'.
-- The status CHECK in supabase_schema.sql is inline/unnamed, so on the
-- live database Postgres auto-named it users_status_check. Rather than
-- assuming that name, drop whichever CHECK on users.status exists
-- (matched by definition), then add the named constraint.
DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.users'::regclass
      AND contype = 'c'
      AND (conname = 'users_status_check' OR pg_get_constraintdef(oid) ILIKE '%status IN%')
  LOOP
    EXECUTE format('ALTER TABLE public.users DROP CONSTRAINT %I', r.conname);
  END LOOP;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'users_status_check'
      AND conrelid = 'public.users'::regclass
  ) THEN
    ALTER TABLE public.users
    ADD CONSTRAINT users_status_check
    CHECK (status IN ('active', 'inactive', 'graduated', 'pending'));
  END IF;
END $$;
