"use client";

import { createContext, useContext, useEffect, useRef, useState } from "react";
import { createSupabaseClient } from "@/lib/supabase/client";
import { readStoredLastVisit, writeStoredLastVisit } from "@/lib/lastVisit";

export type LastVisitState = {
  /** Epoch ms of the previous visit (the baseline badges compare against). Null on a first visit. */
  lastVisit: number | null;
  /** True when no previous visit is recorded — nothing is marked "New". */
  isFirstVisit: boolean;
  /** False until the baseline has been read; badges render nothing before then. */
  ready: boolean;
};

const LastVisitContext = createContext<LastVisitState>({
  lastVisit: null,
  isFirstVisit: false,
  ready: false,
});

export function useLastVisit(): LastVisitState {
  return useContext(LastVisitContext);
}

/**
 * Captures the last-visit baseline once per page load and stamps "now"
 * back to storage, so the NEXT visit compares against this one.
 *
 * Mounted once in the root layout, above both the public shell and the
 * dashboard shell, so the baseline stays stable for the whole session:
 * client-side navigation never re-reads it (badges would vanish
 * mid-session), while a fresh load picks up the previous visit's stamp.
 */
export function LastVisitProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<LastVisitState>({
    lastVisit: null,
    isFirstVisit: false,
    ready: false,
  });
  const doneRef = useRef(false);

  useEffect(() => {
    if (doneRef.current) return;
    doneRef.current = true;
    let cancelled = false;

    (async () => {
      try {
        const supabase = createSupabaseClient();
        const {
          data: { session },
        } = await supabase.auth.getSession();
        const identity = session?.user.id ?? "guest";
        const baseline = readStoredLastVisit(identity);
        writeStoredLastVisit(identity, Date.now());
        if (!cancelled) {
          setState({ lastVisit: baseline, isFirstVisit: baseline === null, ready: true });
        }
      } catch {
        if (!cancelled) {
          setState({ lastVisit: null, isFirstVisit: false, ready: true });
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  return <LastVisitContext.Provider value={state}>{children}</LastVisitContext.Provider>;
}
