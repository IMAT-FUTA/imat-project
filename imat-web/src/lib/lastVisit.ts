/**
 * "What's new since your last visit" (retention audit TOP 5 #3).
 *
 * The last-visit baseline lives in localStorage, keyed per identity:
 * a signed-in member gets their own key (so a shared device never leaks
 * one person's baseline into another's), visitors share the guest key.
 * There is deliberately no server column for this: the badges are
 * computed client-side from a per-device baseline anyway, and a server
 * write on every visit would add a migration + API + RLS surface for
 * marginal cross-device benefit.
 *
 * First visit shows NO badges — there is no previous visit to compare
 * against, so marking everything "New" would be noise.
 */

const STORAGE_PREFIX = "imat_last_visit";

export function lastVisitStorageKey(identity: string): string {
  return `${STORAGE_PREFIX}_${identity}`;
}

export function readStoredLastVisit(identity: string): number | null {
  try {
    const raw = window.localStorage.getItem(lastVisitStorageKey(identity));
    if (!raw) return null;
    const parsed = Number(raw);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
  } catch {
    return null;
  }
}

export function writeStoredLastVisit(identity: string, timestampMs: number): void {
  try {
    window.localStorage.setItem(lastVisitStorageKey(identity), String(timestampMs));
  } catch {
    // Storage unavailable (private mode, blocked) — badges just stay off.
  }
}

/** True when `createdAt` is newer than the last-visit baseline. */
export function isNewSince(
  createdAt: string | null | undefined,
  lastVisitMs: number | null,
): boolean {
  if (!createdAt || lastVisitMs == null) return false;
  const time = new Date(createdAt).getTime();
  return Number.isFinite(time) && time > lastVisitMs;
}
