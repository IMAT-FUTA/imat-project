"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { createSupabaseClient } from "@/lib/supabase/client";
import { useLastVisit } from "./LastVisitProvider";

/**
 * "Since your last visit: N new defects, M resolved" — the reason-to-return
 * line on /portal/analytics and the dashboard home. Counts come from the
 * live defects table (publicly readable, so the same query works signed
 * out): created since the baseline, and resolved (resolved_at) since the
 * baseline. Renders nothing on a first visit or while the counts load.
 */
export default function SinceLastVisitLine({ variant }: { variant: "public" | "dashboard" }) {
  const { lastVisit, isFirstVisit, ready } = useLastVisit();
  const [counts, setCounts] = useState<{ created: number; resolved: number } | null>(null);

  useEffect(() => {
    if (!ready || isFirstVisit || lastVisit == null) return;
    let cancelled = false;
    const supabase = createSupabaseClient();
    const iso = new Date(lastVisit).toISOString();
    Promise.all([
      supabase.from("defects").select("id", { count: "exact", head: true }).gt("created_at", iso),
      supabase
        .from("defects")
        .select("id", { count: "exact", head: true })
        .not("resolved_at", "is", null)
        .gt("resolved_at", iso),
    ])
      .then(([created, resolved]) => {
        if (!cancelled) {
          setCounts({ created: created.count ?? 0, resolved: resolved.count ?? 0 });
        }
      })
      .catch(() => {
        // A failed count must not break the page — just hide the line.
        if (!cancelled) setCounts(null);
      });
    return () => {
      cancelled = true;
    };
  }, [ready, isFirstVisit, lastVisit]);

  if (!ready || isFirstVisit || lastVisit == null || counts === null) return null;

  const base = variant === "public" ? "/issues" : "/dashboard/defects";
  const total = counts.created + counts.resolved;

  return (
    <p className="text-sm text-text2">
      {total === 0 ? (
        <>Nothing has changed since your last visit.</>
      ) : (
        <>
          Since your last visit:{" "}
          <Link href={`${base}?status=reported`} className="font-semibold text-primary hover:underline">
            {counts.created} new defect{counts.created === 1 ? "" : "s"}
          </Link>
          {", "}
          <Link href={`${base}?status=resolved`} className="font-semibold text-primary hover:underline">
            {counts.resolved} resolved
          </Link>
          .
        </>
      )}
    </p>
  );
}
