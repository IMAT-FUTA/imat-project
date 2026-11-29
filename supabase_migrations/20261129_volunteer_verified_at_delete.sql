-- Volunteer logs: stamp when an entry was verified, and let a member
-- delete their own log (the page already has a Delete button, but no
-- DELETE policy existed, so deletes were blocked by RLS).
ALTER TABLE public.volunteer_logs
  ADD COLUMN IF NOT EXISTS verified_at TIMESTAMPTZ;

DROP POLICY IF EXISTS "Members can delete own volunteer logs" ON public.volunteer_logs;
CREATE POLICY "Members can delete own volunteer logs" ON public.volunteer_logs
  FOR DELETE USING (auth.uid() = member_id);
