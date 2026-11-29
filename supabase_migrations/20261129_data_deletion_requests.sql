-- Data deletion requests (NDPA): a signed-in member asks for their
-- personal data to be deleted. The request is recorded and owners/admins
-- are notified through the existing notification path; actual deletion
-- stays owner-executed for now (a person reviews what to remove).
--
-- Storage: data_deletion_requests (user_id, status, requested_at,
-- resolved_at, resolved_by, note). A member reads/inserts only their own
-- requests; owners/admins read all and resolve them.

CREATE TABLE IF NOT EXISTS public.data_deletion_requests (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID REFERENCES public.users(id) ON DELETE CASCADE NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'completed', 'rejected')),
  requested_at TIMESTAMPTZ DEFAULT now(),
  resolved_at TIMESTAMPTZ,
  resolved_by UUID REFERENCES public.users(id),
  note TEXT
);

CREATE INDEX IF NOT EXISTS data_deletion_requests_user_idx
  ON public.data_deletion_requests (user_id);
CREATE INDEX IF NOT EXISTS data_deletion_requests_status_idx
  ON public.data_deletion_requests (status, requested_at);

ALTER TABLE public.data_deletion_requests ENABLE ROW LEVEL SECURITY;

-- Explicit grants (the grants bug of 2026-11-27 taught us not to rely on
-- the schema's blanket grant alone).
GRANT SELECT, INSERT, UPDATE, DELETE ON public.data_deletion_requests
  TO anon, authenticated, service_role;

DROP POLICY IF EXISTS "Members can view own deletion requests" ON public.data_deletion_requests;
CREATE POLICY "Members can view own deletion requests" ON public.data_deletion_requests
  FOR SELECT USING (auth.uid() = user_id OR get_my_role() IN ('admin', 'owner'));

DROP POLICY IF EXISTS "Members can request deletion of own data" ON public.data_deletion_requests;
CREATE POLICY "Members can request deletion of own data" ON public.data_deletion_requests
  FOR INSERT WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Admins can resolve deletion requests" ON public.data_deletion_requests;
CREATE POLICY "Admins can resolve deletion requests" ON public.data_deletion_requests
  FOR UPDATE USING (get_my_role() IN ('admin', 'owner'))
  WITH CHECK (get_my_role() IN ('admin', 'owner'));
