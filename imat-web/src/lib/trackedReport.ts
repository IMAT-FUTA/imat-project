/**
 * "Remember the tracking ID and show 'Your report'" (retention audit
 * TOP 5 #4).
 *
 * After a public /report submission the created defect ID is stored in
 * localStorage, so the visitor is recognised as the reporter on later
 * visits without any account:
 * - the /issues "Track your report" box prefills from it,
 * - the homepage shows a "Your report DEF-X is now <status>" strip,
 * - /issues/[id] shows a "Status changed since you last looked" banner
 *   when the stored last-seen status differs from the live one.
 *
 * One report is remembered at a time — a newer submission replaces the
 * older one. The stored ID is cleared when the visitor dismisses the
 * strip, or when the report is resolved (the strip's job is done then).
 * No server column: this is per-device, per-visitor state, and the
 * defect itself is already public.
 */

const TRACKED_REPORT_KEY = "imat_tracked_report_v1";

export type TrackedReport = {
  /** The defect ID, e.g. "DEF-ABC123". */
  id: string;
  /**
   * The status the visitor last saw on the detail page, or null when they
   * have never opened it. The banner only fires when this is set and
   * differs from the live status.
   */
  lastSeenStatus: string | null;
  /**
   * The one-time delete token returned when this report was submitted, or
   * null when the report predates delete tokens (or was submitted on
   * another device). Only the SHA-256 hash lives on the server; the raw
   * token lives here, on this device, and is never sent anywhere except
   * in the delete request itself.
   */
  deleteToken: string | null;
  /**
   * When this report was submitted (ISO string), or null when unknown.
   * The 10-minute delete window is measured from it; the server enforces
   * the real window from the defect's created_at.
   */
  createdAt: string | null;
};

function parseStored(raw: string | null): TrackedReport | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<TrackedReport>;
    if (typeof parsed.id !== "string" || !parsed.id.trim()) return null;
    return {
      id: parsed.id.trim().toUpperCase(),
      lastSeenStatus: typeof parsed.lastSeenStatus === "string" ? parsed.lastSeenStatus : null,
      deleteToken: typeof parsed.deleteToken === "string" && parsed.deleteToken.length > 0 ? parsed.deleteToken : null,
      createdAt: typeof parsed.createdAt === "string" && parsed.createdAt.length > 0 ? parsed.createdAt : null,
    };
  } catch {
    return null;
  }
}

export function readTrackedReport(): TrackedReport | null {
  try {
    return parseStored(window.localStorage.getItem(TRACKED_REPORT_KEY));
  } catch {
    return null;
  }
}

function writeTrackedReport(tracked: TrackedReport): void {
  try {
    window.localStorage.setItem(TRACKED_REPORT_KEY, JSON.stringify(tracked));
  } catch {
    // Storage unavailable (private mode, blocked) — tracking just stays off.
  }
}

/** Remember a freshly submitted report. Replaces any older stored ID. */
export function rememberTrackedReport(
  id: string,
  opts?: { deleteToken?: string | null; createdAt?: string | null },
): void {
  const clean = id.trim().toUpperCase();
  if (!clean) return;
  writeTrackedReport({
    id: clean,
    lastSeenStatus: null,
    deleteToken: opts?.deleteToken ?? null,
    createdAt: opts?.createdAt ?? null,
  });
}

/**
 * Record the status the visitor has now seen on the detail page, so a
 * later visit can tell whether it changed. Only touches the stored row
 * when it is for this defect.
 */
export function markTrackedReportSeen(id: string, status: string): void {
  const stored = readTrackedReport();
  if (!stored || stored.id !== id.trim().toUpperCase()) return;
  if (stored.lastSeenStatus === status) return;
  writeTrackedReport({ ...stored, lastSeenStatus: status });
}

export function clearTrackedReport(): void {
  try {
    window.localStorage.removeItem(TRACKED_REPORT_KEY);
  } catch {
    // Nothing stored, or storage unavailable — nothing to do.
  }
}
