"use client";

import { Suspense, useEffect, useRef } from "react";
import { usePathname, useSearchParams } from "next/navigation";

/** sessionStorage key holding the previous in-app URL (path + query). */
export const PREV_PATH_KEY = "imat:prev-path";

/**
 * Remembers the previous in-app page so a detail page's Back link can
 * return to the exact list URL (with its filters) via router.back(),
 * without ever leaving the site. The stored path is cleared on a fresh
 * document load, so a stale value from an earlier visit can never send
 * Back somewhere the visitor did not just come from.
 *
 * The full URL is stored — path AND query string. Filter changes on a
 * list push a new URL without changing the pathname, so storing the
 * pathname alone sent Back to the bare list and dropped the filters.
 */
function NavigationTrackerInner() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const query = searchParams.toString();
  const current = query ? `${pathname}?${query}` : pathname;
  const prevRef = useRef<string | null>(null);

  useEffect(() => {
    // Fresh load: forget anything a previous document stored.
    sessionStorage.removeItem(PREV_PATH_KEY);
    prevRef.current = current;
    // Once per document.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const prev = prevRef.current;
    if (prev !== null && prev !== current) {
      try {
        sessionStorage.setItem(PREV_PATH_KEY, prev);
      } catch {
        // Private mode / full storage: back links fall back to the list URL.
      }
    }
    prevRef.current = current;
  }, [current]);

  return null;
}

export function NavigationTracker() {
  return (
    <Suspense fallback={null}>
      <NavigationTrackerInner />
    </Suspense>
  );
}
