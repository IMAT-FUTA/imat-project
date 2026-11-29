/**
 * Public-report draft restore — the pure decision logic, kept out of the
 * page component so it can be run (and tested) without a browser.
 *
 * Stored shape (retention audit batch 7): { savedAt, data }. A pre-batch
 * draft (bare form values, no wrapper) reads as a fresh draft with an
 * unknown save time. A draft older than 7 days is never restored
 * silently — it is offered back (Resume / Start fresh) instead.
 */

export const REPORT_DRAFT_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

export type StoredDraft<T> = { savedAt: number | null; data: Partial<T> };

export type DraftRestoreDecision<T> =
  // Nothing to offer: unparseable, or holds no more than the defaults.
  // The caller should drop the stored key.
  | { kind: "none" }
  // Fresh enough: apply the data and show the "Draft restored" notice.
  | { kind: "restore"; data: Partial<T>; savedAt: number | null }
  // Older than 7 days: offer it, do not apply it silently.
  | { kind: "offer-expired"; data: Partial<T>; savedAt: number };

export function parseStoredDraft<T>(raw: string): StoredDraft<T> | null {
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (parsed && typeof parsed === "object" && "data" in parsed) {
      const wrapped = parsed as { savedAt?: number; data?: Partial<T> };
      if (!wrapped.data || typeof wrapped.data !== "object") return null;
      return { savedAt: typeof wrapped.savedAt === "number" ? wrapped.savedAt : null, data: wrapped.data };
    }
    if (parsed && typeof parsed === "object") {
      return { savedAt: null, data: parsed as Partial<T> };
    }
    return null;
  } catch {
    return null;
  }
}

/** A draft is only a draft if it holds more than the defaults. */
export function draftHasContent<T extends Record<string, unknown>>(data: Partial<T>, defaults: T): boolean {
  const dataRec = data as Record<string, unknown>;
  const defaultsRec = defaults as Record<string, unknown>;
  return Object.keys(dataRec).some(
    (key) => {
      const value = dataRec[key];
      return value !== "" && value !== null && value !== defaultsRec[key];
    },
  );
}

export function decideReportDraftRestore<T extends Record<string, unknown>>(
  raw: string,
  defaults: T,
  now: number,
): DraftRestoreDecision<T> {
  const stored = parseStoredDraft<T>(raw);
  if (!stored) return { kind: "none" };
  if (!draftHasContent(stored.data, defaults)) return { kind: "none" };
  const expired = stored.savedAt !== null && now - stored.savedAt > REPORT_DRAFT_MAX_AGE_MS;
  if (expired) {
    // savedAt is non-null here (the expired check above proves it).
    return { kind: "offer-expired", data: stored.data, savedAt: stored.savedAt as number };
  }
  return { kind: "restore", data: stored.data, savedAt: stored.savedAt };
}
