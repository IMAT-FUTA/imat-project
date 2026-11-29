-- Notification preferences per event type + new notification types
-- (notifications batch, 2026-11-29).
--
-- 1. Per-event toggles on users. The master switch
--    notifications_enabled stays as-is (default false): it gates every
--    channel. The per-event toggles refine within it and default true,
--    so anyone who already has alerts on keeps getting everything until
--    they opt a type out. The self-update trigger only protects
--    id/email/role/status/joined_at/created_at, so members can change
--    these on their own row through the existing profile UPDATE policy.
ALTER TABLE users ADD COLUMN IF NOT EXISTS notify_news BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE users ADD COLUMN IF NOT EXISTS notify_defects BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE users ADD COLUMN IF NOT EXISTS notify_approvals BOOLEAN NOT NULL DEFAULT true;

-- 2. Widen notifications.type CHECK from ('news_update', 'system') to also
--    allow 'defect_update' and 'approval'. The CHECK is inline/unnamed, so
--    drop whichever type CHECK exists, matched by definition, not by name
--    (same pattern as the users.role widening above).
DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.notifications'::regclass
      AND contype = 'c'
      AND (conname = 'notifications_type_check' OR pg_get_constraintdef(oid) ILIKE '%news_update%')
  LOOP
    EXECUTE format('ALTER TABLE public.notifications DROP CONSTRAINT %I', r.conname);
  END LOOP;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'notifications_type_check'
      AND conrelid = 'public.notifications'::regclass
  ) THEN
    ALTER TABLE public.notifications
    ADD CONSTRAINT notifications_type_check
    CHECK (type IN ('news_update', 'system', 'defect_update', 'approval'));
  END IF;
END $$;
