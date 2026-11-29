-- Defect discussion: a member-only comments thread on each defect, plus
-- follow/subscribe so a member is notified when a defect they care about
-- changes. Comments are NOT shown on the public /issues pages — the thread
-- lives on the dashboard defect detail page only.
--
-- Comments: any signed-in member can read and post (applicants cannot
-- post — they are not members yet); an author edits/deletes their own
-- comment; owner/admin can delete any comment.
-- Follows: a member manages only their own follows. The existing
-- notifyDefectWatchers path reads follows (service-role client) and adds
-- followers to its recipient set — no second notification system.

CREATE TABLE IF NOT EXISTS public.defect_comments (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  defect_id TEXT REFERENCES public.defects(id) ON DELETE CASCADE NOT NULL,
  author_id UUID REFERENCES public.users(id) NOT NULL,
  body TEXT NOT NULL,
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.defect_follows (
  defect_id TEXT REFERENCES public.defects(id) ON DELETE CASCADE NOT NULL,
  user_id UUID REFERENCES public.users(id) NOT NULL,
  created_at TIMESTAMPTZ DEFAULT now(),
  PRIMARY KEY (defect_id, user_id)
);

CREATE INDEX IF NOT EXISTS defect_comments_defect_created_idx
  ON public.defect_comments (defect_id, created_at);
CREATE INDEX IF NOT EXISTS defect_follows_user_idx
  ON public.defect_follows (user_id);

ALTER TABLE public.defect_comments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.defect_follows ENABLE ROW LEVEL SECURITY;

-- Explicit grants (the schema's blanket grant covers new tables too, but
-- the grants bug of 2026-11-27 taught us not to rely on that alone).
GRANT SELECT, INSERT, UPDATE, DELETE ON public.defect_comments
  TO anon, authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.defect_follows
  TO anon, authenticated, service_role;

-- Comments: members only to read; members (not applicants) to post.
DROP POLICY IF EXISTS "Members can view defect comments" ON public.defect_comments;
CREATE POLICY "Members can view defect comments" ON public.defect_comments
  FOR SELECT USING (auth.uid() IS NOT NULL);

DROP POLICY IF EXISTS "Members can comment on defects" ON public.defect_comments;
CREATE POLICY "Members can comment on defects" ON public.defect_comments
  FOR INSERT WITH CHECK (
    auth.uid() = author_id
    AND get_my_role() IS NOT NULL
    AND get_my_role() <> 'applicant'
  );

DROP POLICY IF EXISTS "Authors can edit own defect comments" ON public.defect_comments;
CREATE POLICY "Authors can edit own defect comments" ON public.defect_comments
  FOR UPDATE USING (auth.uid() = author_id)
  WITH CHECK (auth.uid() = author_id);

DROP POLICY IF EXISTS "Authors and admins can delete defect comments" ON public.defect_comments;
CREATE POLICY "Authors and admins can delete defect comments" ON public.defect_comments
  FOR DELETE USING (
    auth.uid() = author_id OR get_my_role() IN ('admin', 'owner')
  );

-- Follows: a member manages only their own follows.
DROP POLICY IF EXISTS "Members can view own defect follows" ON public.defect_follows;
CREATE POLICY "Members can view own defect follows" ON public.defect_follows
  FOR SELECT USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Members can follow defects" ON public.defect_follows;
CREATE POLICY "Members can follow defects" ON public.defect_follows
  FOR INSERT WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Members can unfollow defects" ON public.defect_follows;
CREATE POLICY "Members can unfollow defects" ON public.defect_follows
  FOR DELETE USING (auth.uid() = user_id);

-- Keep updated_at fresh on comment edits.
DROP TRIGGER IF EXISTS update_defect_comments_updated_at ON public.defect_comments;
CREATE TRIGGER update_defect_comments_updated_at
BEFORE UPDATE ON public.defect_comments
FOR EACH ROW EXECUTE PROCEDURE update_updated_at_column();
