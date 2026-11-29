-- Contact inbox: in-app replies and a resolved state.
-- Replies are sent from the app via Resend and stored on the message;
-- resolved is a triage state any member can set (same as mark read).
-- Updates run through the service-role client (no UPDATE policy exists
-- on contact_messages); the session + role checks live in the actions.
ALTER TABLE public.contact_messages
  ADD COLUMN IF NOT EXISTS reply_text TEXT,
  ADD COLUMN IF NOT EXISTS replied_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS replied_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS is_resolved BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS resolved_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS resolved_by UUID REFERENCES public.users(id) ON DELETE SET NULL;
