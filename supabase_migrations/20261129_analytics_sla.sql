-- Analytics SLA support: record when a defect was resolved so average
-- resolution time can be computed without joining defect_history.
-- Backfills from the resolved entry in defect_history (latest one wins,
-- so a reopen-then-resolve keeps the most recent resolution). Applied
-- live 2026-11-29; mirrored in supabase_schema.sql (defects.resolved_at).
ALTER TABLE defects ADD COLUMN IF NOT EXISTS resolved_at TIMESTAMPTZ;

UPDATE defects SET resolved_at = (
  SELECT MAX(changed_at)
  FROM defect_history
  WHERE defect_history.defect_id = defects.id
    AND defect_history.new_status = 'resolved'
)
WHERE status = 'resolved'
  AND resolved_at IS NULL;
