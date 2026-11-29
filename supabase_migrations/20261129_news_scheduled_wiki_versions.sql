-- Scheduled broadcasts + wiki version history (2026-11-29)

-- 1. Scheduled broadcasts: a draft with scheduled_at set publishes itself
-- at that time (sweep in src/lib/announcements/scheduled.ts, fired by the
-- publish-scheduled GitHub Actions cron and opportunistically when the
-- news manager loads). Status stays 'draft' until publish, so no
-- CHECK/RLS change is needed.
ALTER TABLE announcements ADD COLUMN IF NOT EXISTS scheduled_at TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS announcements_scheduled_at_idx
  ON announcements(scheduled_at) WHERE status = 'draft';

-- 2. Wiki version history: every content-changing edit snapshots the
-- previous state into wiki_versions (via the trigger below). Restoring a
-- version is itself an edit, so history is never overwritten or deleted.
CREATE TABLE IF NOT EXISTS wiki_versions (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  wiki_page_id UUID NOT NULL REFERENCES wiki_pages(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  slug TEXT NOT NULL,
  category TEXT NOT NULL,
  content_markdown TEXT,
  content_tiptap_json JSONB DEFAULT '{}'::jsonb,
  edited_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS wiki_versions_page_idx
  ON wiki_versions(wiki_page_id, created_at DESC);
ALTER TABLE wiki_versions ENABLE ROW LEVEL SECURITY;
-- No client policies on purpose: versions are read server-side (service-role
-- client) only after the parent page's visibility check, and inserts happen
-- only inside the SECURITY DEFINER trigger below. Clients get nothing.
GRANT SELECT, INSERT, UPDATE, DELETE ON wiki_versions TO service_role;
GRANT SELECT ON wiki_versions TO authenticated;

CREATE OR REPLACE FUNCTION snapshot_wiki_version()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF OLD.content_markdown IS DISTINCT FROM NEW.content_markdown
     OR OLD.content_tiptap_json IS DISTINCT FROM NEW.content_tiptap_json
     OR OLD.title IS DISTINCT FROM NEW.title
     OR OLD.slug IS DISTINCT FROM NEW.slug
     OR OLD.category IS DISTINCT FROM NEW.category THEN
    INSERT INTO wiki_versions
      (wiki_page_id, title, slug, category, content_markdown, content_tiptap_json, edited_by, created_at)
    VALUES (
      OLD.id, OLD.title, OLD.slug, OLD.category, OLD.content_markdown, OLD.content_tiptap_json,
      COALESCE(OLD.last_edited_by, OLD.author_id),
      COALESCE(OLD.updated_at, now())
    );
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS snapshot_wiki_version_on_update ON wiki_pages;
CREATE TRIGGER snapshot_wiki_version_on_update
BEFORE UPDATE ON wiki_pages
FOR EACH ROW EXECUTE FUNCTION snapshot_wiki_version();
