import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Shared autosave-draft helpers (retention audit TOP 5 #2).
 *
 * The pattern copies /apply and /report: form values are saved to
 * localStorage as typed, and a saved draft is OFFERED back with a
 * "Resume your draft from HH:MM — Discard" banner — never applied
 * silently, and cleared only on a successful save/publish/submit.
 *
 * Keys are namespaced `imat_draft_*` so they never collide with the
 * older `imat_public_report_draft_v1` / `imat_apply_form_draft_v1` keys.
 */

/** A draft saved to localStorage: the form values plus when they were saved. */
export type SavedDraft<T> = {
  savedAt: number;
  data: T;
};

const DRAFT_VERSION = 1;

export function readDraft<T>(key: string): SavedDraft<T> | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { version?: number; savedAt?: number; data?: T };
    if (parsed.version !== DRAFT_VERSION || typeof parsed.savedAt !== "number" || parsed.data === undefined) {
      window.localStorage.removeItem(key);
      return null;
    }
    return { savedAt: parsed.savedAt, data: parsed.data };
  } catch {
    return null;
  }
}

export function writeDraft<T>(key: string, data: T): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      key,
      JSON.stringify({ version: DRAFT_VERSION, savedAt: Date.now(), data }),
    );
  } catch {
    // Storage full or unavailable (private mode) — the form still works,
    // it just is not remembered. Never break typing over this.
  }
}

export function removeDraft(key: string): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(key);
  } catch {
    // ignore
  }
}

/** "08:45" today, "28 Nov 08:45" for an older draft. */
export function formatDraftTime(savedAt: number): string {
  const date = new Date(savedAt);
  const time = date.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
  if (date.toDateString() === new Date().toDateString()) return time;
  return `${date.toLocaleDateString(undefined, { day: "numeric", month: "short" })} ${time}`;
}

/**
 * Autosave + resume for one form.
 *
 * - `value` is the current form state (memoize it — a fresh object every
 *   render would reset the save debounce).
 * - `shouldSave` decides whether the state is worth remembering (a form
 *   sitting on its defaults is not a draft, and an edit form whose fields
 *   still match the saved row is not one either). It is also applied to a
 *   stored draft on mount, so a meaningless draft never shows a banner.
 * - `ready` gates the mount read for edit forms whose saved row loads
 *   asynchronously — pass false until the original is known, so the read
 *   is not wasted before shouldSave can compare against it.
 * - The stored draft is only ever OFFERED (pendingDraft + banner); the
 *   caller applies it by calling resumeDraft() and setting its fields.
 * - The autosave effect only starts after the mount read, so an empty
 *   initial form never wipes a stored draft.
 */
export function useFormDraft<T>(
  key: string,
  value: T,
  shouldSave: (value: T) => boolean,
  ready = true,
) {
  const [pendingDraft, setPendingDraft] = useState<SavedDraft<T> | null>(null);
  const readyRef = useRef(false);
  const shouldSaveRef = useRef(shouldSave);
  // Keep the latest shouldSave without re-running the effects that use it
  // (inline predicates change identity every render).
  useEffect(() => {
    shouldSaveRef.current = shouldSave;
  });

  // Read once the form is ready: offer the saved draft, never apply it silently.
  useEffect(() => {
    if (!ready) return;
    const draft = readDraft<T>(key);
    if (draft && shouldSaveRef.current(draft.data)) {
      setPendingDraft(draft);
    }
    readyRef.current = true;
  }, [key, ready]);

  // Autosave as typed (debounced).
  useEffect(() => {
    if (!ready || !readyRef.current) return;
    if (!shouldSaveRef.current(value)) return;
    const timer = window.setTimeout(() => writeDraft(key, value), 500);
    return () => window.clearTimeout(timer);
  }, [key, value, ready]);

  /** Take the offered draft (and hide the banner). Returns null when none. */
  const resumeDraft = useCallback((): T | null => {
    if (!pendingDraft) return null;
    const data = pendingDraft.data;
    setPendingDraft(null);
    return data;
  }, [pendingDraft]);

  /** Throw the offered draft away (banner action). */
  const discardDraft = useCallback(() => {
    removeDraft(key);
    setPendingDraft(null);
  }, [key]);

  /** Clear the stored draft — call on successful save/publish/submit. */
  const clearDraft = useCallback(() => {
    removeDraft(key);
    setPendingDraft(null);
  }, [key]);

  return { pendingDraft, resumeDraft, discardDraft, clearDraft };
}
