-- Replies on public comments: a reply tags the comment it answers so the
-- thread reads clearly. One level only — replies to replies attach to the
-- top-level parent (enforced in the API route, not here).
ALTER TABLE public.defect_comments
  ADD COLUMN IF NOT EXISTS parent_comment_id UUID REFERENCES public.defect_comments(id) ON DELETE CASCADE;

CREATE INDEX IF NOT EXISTS defect_comments_parent_idx
  ON public.defect_comments (defect_id, parent_comment_id);
