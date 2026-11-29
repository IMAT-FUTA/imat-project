-- Reports go through the approval queue (2026-11-29): a generated report is
-- submitted as pending_approval instead of publishing directly. An
-- owner/admin approves (published) or rejects (back to draft with a note)
-- from /dashboard/approvals, reusing the shared lib/approvals/decide.ts
-- machinery. reviewed_by / review_note / updated_at mirror the other three
-- approvable kinds (announcements, wiki_pages, evidence_gallery).
ALTER TABLE reports DROP CONSTRAINT IF EXISTS reports_status_check;
ALTER TABLE reports ADD CONSTRAINT reports_status_check
  CHECK (status IN ('draft', 'review', 'approved', 'published', 'pending_approval'));
ALTER TABLE reports ADD COLUMN IF NOT EXISTS reviewed_by UUID REFERENCES users(id);
ALTER TABLE reports ADD COLUMN IF NOT EXISTS review_note TEXT;
ALTER TABLE reports ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT now();
