"use client";

import { isNewSince } from "@/lib/lastVisit";
import { useLastVisit } from "./LastVisitProvider";

/**
 * Small "New" pill for list cards (newsroom, issue tracker, evidence,
 * wiki). Renders nothing on a first visit, before the baseline is ready,
 * or when the item predates the last visit.
 */
export default function NewBadge({
  createdAt,
  label = "New",
}: {
  createdAt: string | null | undefined;
  label?: string;
}) {
  const { lastVisit, ready } = useLastVisit();
  if (!ready || !isNewSince(createdAt, lastVisit)) return null;
  return (
    <span className="inline-flex items-center rounded-full border border-success/40 bg-success/10 px-2 py-0.5 text-[10px] font-semibold text-success">
      {label}
    </span>
  );
}
