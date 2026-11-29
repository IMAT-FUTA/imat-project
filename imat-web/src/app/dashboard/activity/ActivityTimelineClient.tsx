"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Clock3, Search, Trash2, AlertTriangle, X } from "lucide-react";
import { format, formatDistanceToNow, isToday, isYesterday } from "date-fns";
import FilterChips from "@/components/list/FilterChips";
import EmptyState from "@/components/ui/EmptyState";
import { useListUrlState } from "@/lib/useListUrlState";

type ActivityLog = {
  id: string;
  event_type: string;
  entity_type: string;
  entity_id: string | null;
  title: string;
  details: Record<string, unknown> | null;
  created_at: string;
  actor: { full_name: string | null; email: string | null } | null;
};

export type EntityLink = { label: string; href: string };

type Props = {
  logs: ActivityLog[];
  entityLinks: Record<string, EntityLink>;
  canModerate: boolean;
  deleteActivityLog: (formData: FormData) => void | Promise<void>;
};

const EVENT_LABELS: Record<string, string> = {
  defect_status_updated: "Status updated",
  defect_created: "Defect reported",
  new_defect_reported: "Defect reported",
  announcement_published: "Broadcast published",
  announcement_updated: "Broadcast updated",
  announcement_deleted: "Broadcast deleted",
  announcement_drafted: "Broadcast draft saved",
  announcement_submitted: "Broadcast submitted for approval",
  announcement_approved: "Broadcast approved",
  announcement_rejected: "Broadcast returned for changes",
  report_published: "Report published",
  wiki_created: "Wiki page created",
  wiki_updated: "Wiki page updated",
  wiki_deleted: "Wiki page deleted",
  wiki_submitted: "Wiki page submitted for approval",
  wiki_approved: "Wiki page approved",
  wiki_rejected: "Wiki page returned for changes",
  evidence_submitted: "Evidence submitted for approval",
  evidence_approved: "Evidence approved",
  evidence_rejected: "Evidence returned for changes",
};

const ENTITY_LABELS: Record<string, string> = {
  defect: "Defect",
  report: "Report",
  announcement: "Broadcast",
  wiki_page: "Wiki page",
  evidence: "Evidence",
  application: "Application",
  user: "Member",
  campaign: "Campaign",
};

const STATUS_LABELS: Record<string, string> = {
  reported: "Reported",
  assessed: "Assessed",
  escalated: "Escalated",
  acknowledged_by_works: "Acknowledged by Works",
  resolved: "Resolved",
};

// Stored titles and codes are raw database values ("acknowledged_by_works",
// "defect_status_updated") — render them the way a person would say them.
function humanise(value: string) {
  return value.replace(/[a-z0-9]+(?:_[a-z0-9]+)+/gi, (word) => {
    const lower = word.toLowerCase();
    if (STATUS_LABELS[lower]) return STATUS_LABELS[lower];
    return word
      .split("_")
      .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
      .join(" ");
  });
}

function eventLabel(eventType: string) {
  return EVENT_LABELS[eventType] ?? humanise(eventType);
}

function entityLabel(entityType: string) {
  return ENTITY_LABELS[entityType] ?? humanise(entityType);
}

/** Group event types into the families the owner asked to filter by. */
function eventFamily(eventType: string, entityType: string) {
  if (eventType === "defect_status_updated") return "status";
  if (
    eventType === "defect_created" ||
    eventType === "new_defect_reported" ||
    eventType.endsWith("_submitted")
  )
    return "submissions";
  if (eventType.endsWith("_approved") || eventType.endsWith("_rejected"))
    return "approvals";
  if (entityType === "announcement" || entityType === "campaign") return "broadcasts";
  if (entityType === "wiki_page") return "wiki";
  if (entityType === "evidence") return "evidence";
  if (entityType === "report") return "reports";
  if (entityType === "application") return "applications";
  if (entityType === "user") return "members";
  return "other";
}

const FAMILY_META: Record<string, { label: string; dot: string; border: string }> = {
  status: { label: "Status updates", dot: "bg-warning", border: "border-l-warning" },
  submissions: { label: "Submissions", dot: "bg-primary", border: "border-l-primary" },
  approvals: { label: "Approvals", dot: "bg-success", border: "border-l-success" },
  broadcasts: { label: "Broadcasts", dot: "bg-accent", border: "border-l-accent" },
  wiki: { label: "Wiki", dot: "bg-accent", border: "border-l-accent" },
  evidence: { label: "Evidence", dot: "bg-warning", border: "border-l-warning" },
  reports: { label: "Reports", dot: "bg-primary", border: "border-l-primary" },
  applications: { label: "Applications", dot: "bg-primary", border: "border-l-primary" },
  members: { label: "Members", dot: "bg-success", border: "border-l-success" },
  other: { label: "Other", dot: "bg-text3", border: "border-l-text3" },
};

const FAMILY_ORDER = ["status", "submissions", "approvals", "broadcasts", "wiki", "evidence", "reports", "applications", "members", "other"];

function dateLabel(iso: string) {
  const date = new Date(iso);
  if (isToday(date)) return "Today";
  if (isYesterday(date)) return "Yesterday";
  return format(date, "MMMM d, yyyy");
}

/** Render a heading with the entity reference as a link, not a bare code. */
function HeadingWithLink({ title, entityId, entityLinks }: { title: string; entityId: string | null; entityLinks: Record<string, EntityLink> }) {
  const text = humanise(title);
  const link = entityId ? entityLinks[entityId] : undefined;
  if (link && entityId && text.includes(entityId)) {
    const parts = text.split(entityId);
    return (
      <h2 className="text-base font-semibold text-textDefault">
        {parts[0]}
        <Link href={link.href} className="font-semibold text-primary hover:underline" title={link.label}>
          {entityId}
        </Link>
        {parts.slice(1).join(entityId)}
      </h2>
    );
  }
  // Defect codes in the title that have no resolved link still open the defect.
  const defMatch = text.match(/DEF-[A-Z0-9]+/);
  if (defMatch) {
    const parts = text.split(defMatch[0]);
    return (
      <h2 className="text-base font-semibold text-textDefault">
        {parts[0]}
        <Link href={`/dashboard/defects/${defMatch[0]}`} className="font-semibold text-primary hover:underline">
          {defMatch[0]}
        </Link>
        {parts.slice(1).join(defMatch[0])}
      </h2>
    );
  }
  return <h2 className="text-base font-semibold text-textDefault">{text}</h2>;
}

export default function ActivityTimelineClient({ logs, entityLinks, canModerate, deleteActivityLog }: Props) {
  const [deletingLog, setDeletingLog] = useState<ActivityLog | null>(null);
  // After a "Load more" navigation, return to the last entry the member
  // could see instead of the top of the list (the anchor is stored by
  // LoadMoreButton before the navigation, then cleared here).
  useEffect(() => {
    try {
      const anchor = window.sessionStorage.getItem("imat:activity-anchor");
      if (!anchor) return;
      window.sessionStorage.removeItem("imat:activity-anchor");
      const element = document.getElementById(`activity-${anchor}`);
      if (element) element.scrollIntoView({ block: "start" });
    } catch {
      // Storage or scrolling unavailable — the list still renders.
    }
  }, []);
  // Family + search live in the URL (?family=&q=) so Back, refresh, and a
  // shared link restore the timeline. The server-side ?limit= is left
  // untouched by the sync (unknown params are preserved).
  const [urlFilters, updateUrlFilters, resetUrlFilters] = useListUrlState(
    { family: "all", q: "" },
    { allowed: { family: ["all", ...FAMILY_ORDER] } },
  );
  const activeFamily = urlFilters.family;
  const setActiveFamily = (value: string) => updateUrlFilters({ family: value });
  const query = urlFilters.q;
  const setQuery = (value: string) => updateUrlFilters({ q: value });

  const searched = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return logs;
    return logs.filter((log) => {
      const link = log.entity_id ? entityLinks[log.entity_id] : undefined;
      return `${log.title} ${log.actor?.full_name ?? ""} ${log.actor?.email ?? ""} ${link?.label ?? ""} ${eventLabel(log.event_type)}`.toLowerCase().includes(q);
    });
  }, [logs, query, entityLinks]);

  const familyCounts = useMemo(() => {
    const counts: Record<string, number> = { all: searched.length };
    for (const family of FAMILY_ORDER) counts[family] = 0;
    for (const log of searched) {
      counts[eventFamily(log.event_type, log.entity_type)] += 1;
    }
    return counts;
  }, [searched]);

  const visibleLogs = useMemo(
    () =>
      activeFamily === "all"
        ? searched
        : searched.filter((log) => eventFamily(log.event_type, log.entity_type) === activeFamily),
    [searched, activeFamily],
  );

  // Group by calendar day, newest day first.
  const groups = useMemo(() => {
    const map = new Map<string, ActivityLog[]>();
    for (const log of visibleLogs) {
      const label = dateLabel(log.created_at);
      const list = map.get(label) ?? [];
      list.push(log);
      map.set(label, list);
    }
    return [...map.entries()];
  }, [visibleLogs]);

  return (
    <>
      <div className="mb-4">
        <FilterChips
          chips={[
            { id: "all", label: "All", count: familyCounts.all },
            ...FAMILY_ORDER.filter((family) => familyCounts[family] > 0).map((family) => ({
              id: family,
              label: FAMILY_META[family].label,
              count: familyCounts[family],
            })),
          ]}
          activeId={activeFamily}
          onChange={setActiveFamily}
          ariaLabel="Filter activity by event type"
        />
      </div>

      <div className="relative mb-6">
        <Search
          size={16}
          className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-text3"
        />
        <input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search activity, people, or items…"
          aria-label="Search activity"
          className="w-full rounded-lg border border-soft bg-bg p-3 pl-9 text-textDefault placeholder-text3 focus:border-primary focus:outline-none"
        />
      </div>

      {visibleLogs.length === 0 ? (
        <EmptyState
          icon={Search}
          title="No activity matches"
          body="Try a different search or family filter."
          action={
            <button
              type="button"
              onClick={() => resetUrlFilters()}
              className="text-sm font-semibold text-primary hover:underline"
            >
              Clear filters
            </button>
          }
        />
      ) : (
        <div className="space-y-8">
          {groups.map(([label, groupLogs]) => (
            <section key={label} aria-label={label}>
              <h2 className="mb-3 text-sm font-mono uppercase tracking-wider text-text3">{label}</h2>
              <div className="space-y-4">
                {groupLogs.map((log) => {
                  const family = eventFamily(log.event_type, log.entity_type);
                  const meta = FAMILY_META[family];
                  const link = log.entity_id ? entityLinks[log.entity_id] : undefined;
                  // The heading already names the entity when the title
                  // contains its id — the meta line then only carries the
                  // event, the actor and the date, so nothing repeats.
                  const headingHasEntity = log.entity_id ? humanise(log.title).includes(log.entity_id) : false;
                  const actor = log.actor?.full_name || log.actor?.email || "Unknown user";
                  return (
                    <div key={log.id} id={`activity-${log.id}`} className={`rounded-xl border border-soft border-l-4 ${meta.border} bg-bg2 p-5`}>
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <span className="flex min-w-0 items-start gap-2">
                          <span className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ${meta.dot}`} aria-hidden />
                          <HeadingWithLink title={log.title} entityId={log.entity_id} entityLinks={entityLinks} />
                        </span>
                        <span className="inline-flex items-center gap-1 text-xs font-mono text-text3" title={format(new Date(log.created_at), "MMMM d, yyyy 'at' h:mm a")}>
                          <Clock3 size={12} /> {formatDistanceToNow(new Date(log.created_at), { addSuffix: true })} · {format(new Date(log.created_at), "MMM d, yyyy")}
                        </span>
                      </div>

                      <p className="mt-2 text-xs text-text3">
                        {eventLabel(log.event_type)} · {entityLabel(log.entity_type)}
                        {!headingHasEntity && link ? (
                          <>
                            {" · "}
                            <Link href={link.href} className="font-semibold text-primary hover:underline">
                              {link.label}
                            </Link>
                          </>
                        ) : null}
                        {" · by "}
                        {actor}
                      </p>

                      {canModerate ? (
                        <div className="mt-4 flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={() => setDeletingLog(log)}
                            className="inline-flex items-center gap-2 rounded-lg border border-danger/40 bg-danger/10 px-3 py-1.5 text-xs font-semibold text-danger hover:bg-danger/20 transition-colors"
                          >
                            <Trash2 size={14} /> Delete
                          </button>
                        </div>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      )}

      {deletingLog ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <button
            type="button"
            aria-label="Close delete confirmation"
            onClick={() => setDeletingLog(null)}
            className="absolute inset-0 bg-black/60 backdrop-blur-sm"
          />

          <div className="relative z-10 w-full max-w-md overflow-hidden rounded-xl border border-danger/30 bg-bg2 shadow-2xl shadow-black/40">
            <div className="border-b border-soft bg-danger/5 p-5">
              <div className="flex items-start justify-between gap-3">
                <div className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-danger/30 bg-danger/15 text-danger">
                  <AlertTriangle size={18} />
                </div>
                <button
                  type="button"
                  onClick={() => setDeletingLog(null)}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-soft text-text3 hover:text-textDefault hover:border-text3 transition-colors"
                  aria-label="Close"
                >
                  <X size={14} />
                </button>
              </div>
              <h3 className="mt-4 text-lg font-bold text-textDefault">Delete activity log?</h3>
              <p className="mt-2 text-sm text-text2">This will permanently remove this timeline entry and cannot be undone.</p>
            </div>

            <form action={deleteActivityLog} className="p-5 flex justify-end gap-2">
              <input type="hidden" name="id" value={deletingLog.id} />
              <button
                type="button"
                onClick={() => setDeletingLog(null)}
                className="rounded-lg border border-soft px-4 py-2 text-sm font-semibold text-text3 hover:border-text3 hover:text-textDefault transition-colors"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="inline-flex items-center gap-2 rounded-lg border border-danger/40 bg-danger px-4 py-2 text-sm font-semibold text-white hover:brightness-110 transition"
              >
                <Trash2 size={14} /> Delete
              </button>
            </form>
          </div>
        </div>
      ) : null}
    </>
  );
}
