-- Thumbs up / down on public comments. One reaction per reactor per
-- comment (toggle behaviour lives in the API route). reactor_key is
-- "member:<uuid>" for signed-in members and "visitor:<token>" for
-- visitors; ip_hash records a hash of the client IP for abuse limiting
-- — raw IPs are never stored. No RLS policies: all reads/writes go
-- through service-role API routes (service role bypasses RLS).
CREATE TABLE IF NOT EXISTS public.comment_reactions (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  comment_id UUID NOT NULL REFERENCES public.defect_comments(id) ON DELETE CASCADE,
  reactor_key TEXT NOT NULL,
  reaction TEXT NOT NULL CHECK (reaction IN ('up', 'down')),
  ip_hash TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (comment_id, reactor_key)
);

CREATE INDEX IF NOT EXISTS comment_reactions_comment_idx
  ON public.comment_reactions (comment_id);

ALTER TABLE public.comment_reactions ENABLE ROW LEVEL SECURITY;
