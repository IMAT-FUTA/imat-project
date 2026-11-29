"use client";

import { isNewSince } from "@/lib/lastVisit";
import { useLastVisit } from "./LastVisitProvider";

/**
 * "Updated since your last visit" pill for a wiki detail page. Renders
 * nothing on a first visit or when the page predates the last visit.
 */
export default function UpdatedSinceNote({ updatedAt }: { updatedAt: string | null | undefined }) {
  const { lastVisit, ready } = useLastVisit();
  if (!ready || !isNewSince(updatedAt, lastVisit)) return null;
  return (
    <span className="mb-5 inline-flex items-center rounded-full border border-success/40 bg-success/10 px-2 py-1 text-[11px] font-semibold text-success">
      Updated since your last visit
    </span>
  );
}
