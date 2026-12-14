-- Application messages (20261213): a waitlisted applicant can ask to
-- move up the waitlist; the request lands as a message under their own
-- application card on the dashboard, where reviewers see it. One row per
-- request, so repeat requests accumulate instead of overwriting the
-- review notes (a single review_notes column cannot hold both). Only
-- the service-role API writes here — RLS is enabled with no public
-- policy, so browser clients cannot read or write it directly.
-- Safe to run twice: IF NOT EXISTS.
CREATE TABLE IF NOT EXISTS public.application_messages (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  application_id UUID NOT NULL REFERENCES public.applications(id) ON DELETE CASCADE,
  kind TEXT NOT NULL DEFAULT 'waitlist_request',
  body TEXT NOT NULL,
  created_at TIMESTAMPTZ DEFAULT now()
);

CREATE INDEX IF NOT EXISTS application_messages_application_created_idx
  ON public.application_messages (application_id, created_at);

ALTER TABLE public.application_messages ENABLE ROW LEVEL SECURITY;
