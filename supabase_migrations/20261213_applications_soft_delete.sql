-- Application soft delete (20261213): deleting a card from the review
-- queue must not erase the applicant. A deleted card is hidden from the
-- queue but kept in the table, so a later re-application still shows the
-- earlier application and its outcome in the history badge. The delete
-- route only stamps this column; no row is ever removed.
-- Safe to run twice: IF NOT EXISTS.
ALTER TABLE public.applications
  ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS applications_email_deleted_at_idx
  ON public.applications (email, deleted_at);
