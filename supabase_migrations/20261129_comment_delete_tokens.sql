-- Visitor comment self-delete (20261129): one delete token per comment.
-- When a visitor posts, the API generates a random token, stores only its
-- SHA-256 hash here, and returns the raw token to that browser once.
-- The browser keeps the token in localStorage; deleting sends the token,
-- and the API deletes the row only when the hash matches.
-- Member comments keep this NULL (members delete by account); owner/admin
-- delete any comment without a token.
-- Safe to run twice: IF NOT EXISTS.
ALTER TABLE public.defect_comments
  ADD COLUMN IF NOT EXISTS delete_token_hash TEXT;
