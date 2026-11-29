"use client";

import { isNewSince } from "@/lib/lastVisit";
import { useLastVisit } from "./LastVisitProvider";

/**
 * Wiki-card badge: "New" when the page was created since the last visit,
 * "Updated" when it was only edited since then. A page's newness is its
 * last update — the list is sorted by updated_at — so an old page edited
 * yesterday still deserves a marker, but never both pills at once.
 */
export default function WikiNewBadge({
  createdAt,
  updatedAt,
}: {
  createdAt: string | null | undefined;
  updatedAt: string | null | undefined;
}) {
  const { lastVisit, ready } = useLastVisit();
  if (!ready || lastVisit == null) return null;
  const label = isNewSince(createdAt, lastVisit)
    ? "New"
    : isNewSince(updatedAt, lastVisit)
      ? "Updated"
      : null;
  if (!label) return null;
  return (
    <span className="inline-flex items-center rounded-full border border-success/40 bg-success/10 px-2 py-0.5 text-[10px] font-semibold text-success">
      {label}
    </span>
  );
}
