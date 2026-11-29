-- Mail Log: store the sent body so a failed send can be retried verbatim.
-- Rows logged before this migration have NULL bodies; those are retried
-- by rebuilding the mail from its source record where possible
-- (application_received, contact_received, contact_reply, announcement,
-- rejection). One-time-link mail (acceptance, invite, password_reset)
-- and general mail cannot be rebuilt from an old row.
ALTER TABLE public.email_logs
  ADD COLUMN IF NOT EXISTS body_html TEXT,
  ADD COLUMN IF NOT EXISTS body_text TEXT;
