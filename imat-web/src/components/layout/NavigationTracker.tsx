"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";

/** sessionStorage key holding the previous in-app pathname. */
export const PREV_PATH_KEY = "imat:prev-path";

/**
 * Remembers the previous in-app page so a detail page's Back link can
 * return to the exact list URL (with its filters) via router.back(),
 * without ever leaving the site. The stored path is cleared on a fresh
 * document load, so a stale value from an earlier visit can never send
 * Back somewhere the visitor did not just come from.
 */
export function NavigationTracker() {
  const pathname = usePathname();
  const prevRef = useRef<string | null>(null);

  useEffect(() => {
    // Fresh load: forget anything a previous document stored.
    sessionStorage.removeItem(PREV_PATH_KEY);
    prevRef.current = pathname;
    // Once per document.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const prev = prevRef.current;
    if (prev !== null && prev !== pathname) {
      try {
        sessionStorage.setItem(PREV_PATH_KEY, prev);
      } catch {
        // Private mode / full storage: back links fall back to the list URL.
      }
    }
    prevRef.current = pathname;
  }, [pathname]);

  return null;
}
