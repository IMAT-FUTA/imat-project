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
 * - Changes are written back with router.replace (no scroll jump, no new
 *   history entry), debounced 300ms so typing in a search box doesn't
 *   spam the URL.
 * - Keys at their default value are omitted from the URL, keeping links short.
 * - Unknown query params (e.g. activity's ?limit=) are left untouched.
 * - Back / forward navigation re-reads the URL into state.
 *
 * Any component using this hook must sit under a <Suspense> boundary —
 * useSearchParams needs one while the route is prerendered.
 */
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
  useEffect(() => {
    if (paramsString === lastWrittenRef.current) return;
    lastWrittenRef.current = paramsString;
    setState(readFrom(new URLSearchParams(paramsString)));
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
      lastWrittenRef.current = next;
      router.replace(next ? `${pathname}?${next}` : pathname, { scroll: false });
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
