"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

export type ListUrlStateOptions<T extends Record<string, string>> = {
  /** Allowed values per key — a URL value outside the list falls back to the default. */
  allowed?: Partial<Record<keyof T, readonly string[]>>;
};

/**
 * Keeps a flat set of string list-filter values in sync with the URL, so
 * Back, refresh, and a shared link restore the list instead of resetting
 * it to "All".
 *
 * - Initial values come from the URL (defaults when a key is absent, or
 *   when its value is not in the `allowed` list for that key).
 * - Changes are written back debounced 300ms (no scroll jump). Discrete
 *   changes — tapping a chip, picking a select/sort option, clearing —
 *   use router.push, so Back steps back through filter changes instead of
 *   leaving the page. Text input (q / search / review_q) keeps using
 *   router.replace, so typing does not spam history.
 * - Keys at their default value are omitted from the URL, keeping links short.
 * - Unknown query params (e.g. activity's ?limit=) are left untouched.
 * - Back / forward navigation re-reads the URL into state.
 *
 * Any component using this hook must sit under a <Suspense> boundary —
 * useSearchParams needs one while the route is prerendered.
 */

// Keys fed by a text input: typing in them replaces the URL (no history
// entry per keystroke). Every other key is a chip/select/toggle, and a
// change to one pushes a history entry so Back restores the previous filter.
const TEXT_KEYS = new Set(["q", "search", "review_q"]);
export function useListUrlState<T extends Record<string, string>>(
  defaults: T,
  options: ListUrlStateOptions<T> = {},
) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const paramsString = searchParams.toString();
  // Defaults are constant per list — the inline literal identity may change
  // per render, but the values never do, so reading them from the closure
  // (not a ref) is safe here.
  const allowed = options.allowed;

  const readFrom = (source: URLSearchParams): T => {
    const next = { ...defaults };
    for (const key of Object.keys(defaults)) {
      const value = source.get(key);
      if (value === null) continue;
      const allowedForKey = allowed?.[key as keyof T];
      if (allowedForKey && !allowedForKey.includes(value)) continue;
      next[key as keyof T] = value as T[keyof T];
    }
    return next;
  };

  const [state, setState] = useState<T>(() => readFrom(searchParams));

  // Adopt external URL changes (Back / forward / a shared link / a server link).
  const lastWrittenRef = useRef<string>(paramsString);
  // The state the URL was last written from — what a new write is diffed
  // against to decide push (discrete change) vs replace (typing only).
  const lastWrittenStateRef = useRef<T>(readFrom(searchParams));
  useEffect(() => {
    if (paramsString === lastWrittenRef.current) return;
    lastWrittenRef.current = paramsString;
    const adopted = readFrom(new URLSearchParams(paramsString));
    lastWrittenStateRef.current = adopted;
    setState(adopted);
    // readFrom is stable (refs only) — re-running on the params string is enough.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paramsString]);

  // Write state changes back to the URL, debounced.
  useEffect(() => {
    const timer = window.setTimeout(() => {
      const params = new URLSearchParams(paramsString);
      for (const [key, value] of Object.entries(state)) {
        if (value === "" || value === defaults[key]) params.delete(key);
        else params.set(key, value);
      }
      const next = params.toString();
      if (next === lastWrittenRef.current) return;
      // A change to any non-text key is a discrete filter step (chip,
      // select, sort, clear) — push a history entry so Back restores the
      // previous filter. Typing only replaces, so the history stays clean.
      const isDiscreteChange = Object.keys(state).some(
        (key) => !TEXT_KEYS.has(key) && state[key as keyof T] !== lastWrittenStateRef.current[key as keyof T],
      );
      lastWrittenRef.current = next;
      lastWrittenStateRef.current = state;
      const url = next ? `${pathname}?${next}` : pathname;
      if (isDiscreteChange) router.push(url, { scroll: false });
      else router.replace(url, { scroll: false });
    }, 300);
    return () => window.clearTimeout(timer);
    // paramsString is read fresh from the latest render's closure each time
    // state changes; the adopt-effect above owns external changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state, pathname, router]);

  const update = (patch: Partial<T>) => setState((prev) => ({ ...prev, ...patch }));
  const reset = () => setState({ ...defaults });

  return [state, update, reset] as const;
}
