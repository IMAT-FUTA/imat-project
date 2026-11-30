/**
 * Silent background refresh for the public tracker + map: every
 * FEED_POLL_MS the pages re-fetch the cached public feed and update in
 * place when the data changed. Polling the edge-cached route costs the
 * database nothing (all polls in a 30s window share one cached
 * response) — no Supabase Realtime, no websockets, no direct Supabase
 * polling. Only runs while the tab is visible; a hidden tab pauses and
 * refreshes once on return.
 */

/** How often the public pages re-fetch the cached feed (30 seconds). */
export const FEED_POLL_MS = 30_000;

/**
 * Merge freshly fetched rows into the loaded list by id, returning the
 * previous array reference when nothing actually changed (so the caller
 * can skip setState entirely — no re-render, no flicker). Brand-new
 * rows are prepended: new defects are created now, so in the
 * newest-first ordering they belong at the top. Rows are never removed
 * here — defects are never deleted, so a row missing from the fresh
 * window is just outside the window, not gone.
 */
export function mergeRowsById<T extends { id: string }>(prev: T[], fresh: T[]): T[] {
  if (fresh.length === 0) return prev;
  const freshById = new Map(fresh.map((d) => [d.id, d]));
  let changed = false;
  const next = prev.map((d) => {
    const f = freshById.get(d.id);
    if (!f) return d;
    if (JSON.stringify(f) !== JSON.stringify(d)) {
      changed = true;
      return f;
    }
    return d;
  });
  const prevIds = new Set(prev.map((d) => d.id));
  const brandNew = fresh.filter((d) => !prevIds.has(d.id));
  if (brandNew.length > 0) return [...brandNew, ...next];
  return changed ? next : prev;
}
