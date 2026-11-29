-- Public report reporter contact details (optional, visitor-supplied).
-- Shown only to owner/admin on the internal defect detail page; never
-- selected by any public query. Defense in depth: anonymous API callers
-- cannot read these columns at all (column-level revoke on anon).
ALTER TABLE defects ADD COLUMN IF NOT EXISTS reporter_name TEXT;
ALTER TABLE defects ADD COLUMN IF NOT EXISTS reporter_email TEXT;
ALTER TABLE defects ADD COLUMN IF NOT EXISTS reporter_phone TEXT;

REVOKE SELECT (reporter_name, reporter_email, reporter_phone) ON defects FROM anon;
