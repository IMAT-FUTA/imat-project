-- Backfill defect_history for defects whose status changed before the
-- lifecycle build (2026-11-29) started writing history rows, so their
-- public and dashboard timelines show the real status instead of only the
-- original "Reported" entry. One row per defect: reported -> current
-- status, stamped at the defect's updated_at, attributed to the reporter
-- when known. Idempotent: the NOT EXISTS guard skips any defect whose
-- current status is already recorded (including reassignment rows that
-- carry no status change).
INSERT INTO defect_history (defect_id, old_status, new_status, changed_by, notes, changed_at)
SELECT d.id, 'reported', d.status, d.reported_by,
  'Status recorded before the timeline existed.',
  d.updated_at
FROM defects d
WHERE d.status <> 'reported'
  AND NOT EXISTS (
    SELECT 1 FROM defect_history h
    WHERE h.defect_id = d.id AND h.new_status = d.status
  );
