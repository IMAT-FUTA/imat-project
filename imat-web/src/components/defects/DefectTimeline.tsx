"use client";

import { formatDistanceToNow } from "date-fns";
import { STATUS_LABEL } from "@/lib/defects";
import { isNewSince } from "@/lib/lastVisit";
import { useLastVisit } from "@/components/lastVisit/LastVisitProvider";

export type TimelineEntry = {
  id: string;
  oldStatus: string | null;
  newStatus: string;
  note: string | null;
  changedAt: string;
  changerName: string | null;
};

/**
 * Vertical status timeline for a defect. Entries are newest first; the
 * first entry is always the original report, synthesised from the defect
 * itself (defect_history only starts recording once the lifecycle actions
 * run). The public view shows statuses + dates only — notes and officer
 * names are internal.
 */
export default function DefectTimeline({
  entries,
  createdAt,
  reporterName,
  showDetails = true,
}: {
  entries: TimelineEntry[];
  createdAt: string;
  reporterName: string | null;
  showDetails?: boolean;
}) {
  const rows: Array<TimelineEntry & { isCreation?: boolean }> = [
    ...entries,
    {
      id: "creation",
      oldStatus: null,
      newStatus: "reported",
      note: null,
      changedAt: createdAt,
      changerName: reporterName,
      isCreation: true,
    },
  ];

  // "Changed since your last visit" — entries newer than the baseline
  // get a New pill, and a one-line summary sits above the timeline.
  // Nothing renders on a first visit (no baseline to compare against).
  const { lastVisit, ready } = useLastVisit();
  const newCount =
    ready && lastVisit != null
      ? rows.filter((entry) => isNewSince(entry.changedAt, lastVisit)).length
      : 0;

  return (
    <>
      {newCount > 0 && (
        <p className="mb-3 text-xs font-semibold text-success">
          {newCount} update{newCount === 1 ? "" : "s"} since your last visit
        </p>
      )}
      <ol className="relative space-y-5 border-l border-soft pl-5">
      {rows.map((entry) => {
        const isReassignment = entry.oldStatus === entry.newStatus && !entry.isCreation;
        const label = entry.isCreation
          ? "Reported"
          : isReassignment
            ? "Reassigned"
            : `${STATUS_LABEL[entry.oldStatus ?? ""] ?? entry.oldStatus} → ${STATUS_LABEL[entry.newStatus] ?? entry.newStatus}`;
        const isNew = ready && isNewSince(entry.changedAt, lastVisit);
        return (
          <li key={entry.id} className="relative">
            <span
              className={`absolute -left-[27px] top-1 h-2.5 w-2.5 rounded-full border-2 border-bg ${
                entry.newStatus === "resolved" ? "bg-success" : entry.isCreation ? "bg-primary" : "bg-warning"
              }`}
            />
            <p className="flex flex-wrap items-center gap-2 text-sm font-bold text-textDefault">
              {label}
              {isNew && (
                <span className="inline-flex items-center rounded-full border border-success/40 bg-success/10 px-2 py-0.5 text-[10px] font-semibold text-success">
                  New
                </span>
              )}
            </p>
            {showDetails && entry.note ? (
              <p className="mt-0.5 whitespace-pre-wrap text-sm leading-relaxed text-text2">{entry.note}</p>
            ) : null}
            <p className="mt-1 text-xs text-text3">
              {showDetails && entry.changerName ? `${entry.changerName} · ` : ""}
              {formatDistanceToNow(new Date(entry.changedAt), { addSuffix: true })} ·{" "}
              {new Date(entry.changedAt).toLocaleDateString(undefined, {
                day: "numeric",
                month: "short",
                year: "numeric",
              })}
            </p>
          </li>
        );
      })}
    </ol>
    </>
  );
}
