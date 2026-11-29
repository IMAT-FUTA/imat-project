-- Public comments on defects: visitors (no account) can comment on a
-- public defect detail page (/issues/[id]). Member discussion comments
-- stay member-only: only rows posted through the public form
-- (is_public = true) are visible to visitors; the dashboard discussion
-- thread is unchanged.
--
-- Columns:
--   author_id   nullable now — a visitor has no users row.
--   author_name display name typed by the visitor (also stored when a
--               signed-in member posts publicly).
--   is_hidden   member moderation: hidden rows are invisible to visitors
--               and shown to members marked as hidden.
--   is_public   true only for comments posted via the public form.
-- RLS: one new SELECT policy for visitors (visible public comments only).
-- Inserts go through the service-role API route
-- (POST /api/defects/[id]/comments), so no new INSERT policy is needed;
-- hide/unhide goes through POST .../comments/[commentId]/hide, so no new
-- UPDATE policy is needed either.

ALTER TABLE public.defect_comments
  ALTER COLUMN author_id DROP NOT NULL;

ALTER TABLE public.defect_comments
  ADD COLUMN IF NOT EXISTS author_name TEXT;

ALTER TABLE public.defect_comments
  ADD COLUMN IF NOT EXISTS is_hidden BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE public.defect_comments
  ADD COLUMN IF NOT EXISTS is_public BOOLEAN NOT NULL DEFAULT false;

CREATE INDEX IF NOT EXISTS defect_comments_public_created_idx
  ON public.defect_comments (defect_id, created_at)
  WHERE is_public = true;

DROP POLICY IF EXISTS "Anyone can view visible public comments" ON public.defect_comments;
CREATE POLICY "Anyone can view visible public comments" ON public.defect_comments
  FOR SELECT USING (is_public = true AND is_hidden = false);
