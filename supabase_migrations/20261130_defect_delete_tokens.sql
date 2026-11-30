-- Reporter defect self-delete (20261130): one delete token per public report.
-- When a visitor submits a report, the API generates a random token, stores
-- only its SHA-256 hash here, and returns the raw token to that browser
-- once. The browser keeps the token with the tracked report; deleting sends
-- the token, and the API deletes the row only when the hash matches AND the
-- defect was created within the last 10 minutes (enforced server-side).
-- Member-created defects keep this NULL (no token is issued on the
-- dashboard create path); owner/admin delete any defect without a token.
-- Safe to run twice: IF NOT EXISTS.
ALTER TABLE public.defects
  ADD COLUMN IF NOT EXISTS delete_token_hash TEXT;
