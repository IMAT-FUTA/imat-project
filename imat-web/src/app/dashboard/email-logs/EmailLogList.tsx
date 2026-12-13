"use client";

import { useMemo, useState } from "react";
import { ChevronDown, ChevronsDownUp, ChevronsUpDown, RotateCcw, Search } from "lucide-react";
import { toast } from "react-hot-toast";
import { format } from "date-fns";
import FilterChips from "@/components/list/FilterChips";
import MobileFilterPanel from "@/components/ui/MobileFilterPanel";
import { retryAllFailedEmails, retryEmailLog } from "./actions";
import { useListUrlState } from "@/lib/useListUrlState";

export type EmailLogRow = {
  id: string;
  type: string;
  recipient: string;
  subject: string;
  status: string;
  resend_id: string | null;
  error: string | null;
  created_at: string;
  /** Set for failed rows only: whether the send can be retried. */
  retryable?: boolean;
  retryReason?: string | null;
};

const TYPE_LABELS: Record<string, string> = {
  application_received: "Application received",
  acceptance: "Acceptance",
  rejection: "Rejection",
  invite: "Invite",
  password_reset: "Password reset",
  announcement: "Announcement",
  contact_received: "Contact confirmation",
  contact_reply: "Contact reply",
  general: "General",
};

function formatType(type: string) {
  return TYPE_LABELS[type] ?? type.replaceAll("_", " ");
}

type CategoryId =
  | "all"
  | "announcements"
  | "applications"
  | "password_resets"
  | "contact"
  | "other";

const CATEGORIES: { id: CategoryId; label: string }[] = [
  { id: "all", label: "All" },
  { id: "announcements", label: "Announcements" },
  { id: "applications", label: "Applications" },
  { id: "password_resets", label: "Password resets" },
  { id: "contact", label: "Contact" },
  { id: "other", label: "Other" },
];

/** Which category a log type belongs to. Anything not listed lands in Other. */
function categoryOf(type: string): Exclude<CategoryId, "all"> {
  if (type === "announcement") return "announcements";
  if (
    type === "acceptance" ||
    type === "rejection" ||
    type === "application_received" ||
    type === "invite"
  )
    return "applications";
  if (type === "password_reset") return "password_resets";
  if (type.startsWith("contact")) return "contact";
  return "other";
}

type LogGroup = {
  key: string;
  type: string;
  subject: string;
  createdAt: string;
  rows: EmailLogRow[];
};

/**
 * Two rows belong to one send event when they share the same type, the same
 * subject, and the same created_at minute. That is the announcement fan-out
 * case: one publish logs one row per recipient within the same minute, so
 * they collapse into a single card. Rows from different minutes (or with a
 * different subject/type) stay separate, even for the same announcement.
 */
function groupLogs(rows: EmailLogRow[]): LogGroup[] {
  const groups = new Map<string, LogGroup>();
  for (const row of rows) {
    const minute = row.created_at.slice(0, 16);
    const key = `${row.type}|${row.subject}|${minute}`;
    const existing = groups.get(key);
    if (existing) {
      existing.rows.push(row);
    } else {
      groups.set(key, {
        key,
        type: row.type,
        subject: row.subject,
        createdAt: row.created_at,
        rows: [row],
      });
    }
  }
  return [...groups.values()];
}

function formatWhen(iso: string) {
  return format(new Date(iso), "MMM d, yyyy HH:mm");
}

function statusSummary(rows: EmailLogRow[]) {
  const sent = rows.filter((row) => row.status === "sent").length;
  const failed = rows.length - sent;
  if (failed === 0) return `${sent} sent`;
  if (sent === 0) return `${failed} failed`;
  return `${sent} sent · ${failed} failed`;
}

/** Where a log row's subject record lives, so a failed send can be traced
    back to the thing it was about. Application mail keys off the
    recipient's email; announcement mail off the subject. */
function recordHrefFor(row: EmailLogRow): string | null {
  const email = encodeURIComponent(row.recipient);
  if (
    row.type === "application_received" ||
    row.type === "acceptance" ||
    row.type === "rejection" ||
    row.type === "invite"
  ) {
    return `/dashboard/applications?q=${email}`;
  }
  if (row.type === "announcement") {
    return `/dashboard/news?q=${encodeURIComponent(row.subject)}`;
  }
  if (row.type === "contact_received" || row.type === "contact_reply") {
    return `/dashboard/contact-messages?q=${email}`;
  }
  if (row.type === "password_reset") {
    return `/dashboard/directory?q=${email}`;
  }
  return null;
}

export default function EmailLogList({ logs }: { logs: EmailLogRow[] }) {
  // Category + search + failed-only live in the URL
  // (?category=&q=&failed=1) so Back, refresh, and a shared link restore
  // the log.
  const [urlFilters, updateUrlFilters] = useListUrlState(
    { category: "all", q: "", failed: "" },
    {
      allowed: {
        category: ["all", "announcements", "applications", "password_resets", "contact", "other"],
        failed: ["1"],
      },
    },
  );
  const activeCategory = urlFilters.category as CategoryId;
  const setActiveCategory = (value: CategoryId) => updateUrlFilters({ category: value });
  const query = urlFilters.q;
  const setQuery = (value: string) => updateUrlFilters({ q: value });
  const failedOnly = urlFilters.failed === "1";
  const setFailedOnly = (value: boolean) => updateUrlFilters({ failed: value ? "1" : "" });
  const [expandedKeys, setExpandedKeys] = useState<Set<string>>(new Set());
  const [visibleCount, setVisibleCount] = useState(100);

  const searched = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return logs;
    return logs.filter(
      (log) =>
        log.recipient.toLowerCase().includes(q) ||
        log.subject.toLowerCase().includes(q) ||
        log.status.toLowerCase().includes(q) ||
        (log.error ?? "").toLowerCase().includes(q),
    );
  }, [logs, query]);

  // Chip counts are the true totals per category — they do not shrink
  // as you type (the visible list is what the search filters).
  const counts = useMemo(() => {
    const result: Record<CategoryId, number> = {
      all: logs.length,
      announcements: 0,
      applications: 0,
      password_resets: 0,
      contact: 0,
      other: 0,
    };
    for (const log of logs) {
      result[categoryOf(log.type)] += 1;
    }
    return result;
  }, [logs]);

  const groups = useMemo(() => {
    const categoryFiltered =
      activeCategory === "all"
        ? searched
        : searched.filter((log) => categoryOf(log.type) === activeCategory);
    const grouped = groupLogs(categoryFiltered);
    // Failed only: keep a send event when any of its rows failed, with
    // the whole group (sent rows included) so the context stays visible.
    return failedOnly
      ? grouped.filter((group) => group.rows.some((row) => row.status === "failed"))
      : grouped;
  }, [searched, activeCategory, failedOnly]);

  const totalEmails = groups.reduce((sum, group) => sum + group.rows.length, 0);
  const failedEmails = groups.reduce(
    (sum, group) =>
      sum + group.rows.filter((row) => row.status === "failed").length,
    0,
  );

  function toggleExpanded(key: string) {
    setExpandedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) {
        next.delete(key);
      } else {
        next.add(key);
      }
      return next;
    });
  }

  function expandAll() {
    setExpandedKeys(new Set(groups.map((group) => group.key)));
  }

  function collapseAll() {
    setExpandedKeys(new Set());
  }

  const activeLabel =
    CATEGORIES.find((category) => category.id === activeCategory)?.label ?? "All";

  return (
    <div>
      <p className="text-text2 max-w-2xl">
        {groups.length > 0 ? (
          <>
            {activeCategory === "all" ? (
              <>
                {groups.length} send{groups.length === 1 ? "" : "s"} ·{" "}
                {totalEmails} email{totalEmails === 1 ? "" : "s"}
              </>
            ) : (
              <>
                {activeLabel}: {groups.length} send
                {groups.length === 1 ? "" : "s"} · {totalEmails} email
                {totalEmails === 1 ? "" : "s"}
              </>
            )}
            {failedEmails > 0
              ? `, ${failedEmails} failed.`
              : ", all sent."}
          </>
        ) : (
          "No emails have been sent yet — entries appear here as the site sends mail. Mail logging started on 27 November 2026."
        )}
      </p>

      {/* Category chips — counts reflect the current search. */}
      <MobileFilterPanel
        badge={
          (activeCategory !== "all" ? 1 : 0) +
          (query.trim() ? 1 : 0) +
          (failedOnly ? 1 : 0)
        }
        summary={
          <span className="text-xs font-normal text-text3">
            {groups.length} shown
          </span>
        }
      >
      <div className="mt-6 flex flex-wrap items-center gap-3">
        <FilterChips
          chips={CATEGORIES.map((category) => ({
            id: category.id,
            label: category.label,
            count: counts[category.id],
          }))}
          activeId={activeCategory}
          onChange={(id) => setActiveCategory(id as CategoryId)}
          ariaLabel="Filter mail by category"
        />
        {failedEmails > 0 && (
          <button
            type="button"
            onClick={() => setFailedOnly(!failedOnly)}
            aria-pressed={failedOnly}
            className={`shrink-0 rounded-lg border px-3 py-1.5 text-xs font-bold transition-colors ${failedOnly ? "border-danger bg-danger/10 text-danger" : "border-soft bg-bg text-textDefault hover:border-danger"}`}
          >
            Failed only ({failedEmails})
          </button>
        )}
      </div>

      {/* Search — matches recipient email or subject, works with the chips. */}
      <div className="relative mt-4">
        <Search
          size={16}
          className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-text3"
        />
        <input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search by recipient, subject, status or error…"
          aria-label="Search by recipient, subject, status or error"
          className="w-full rounded-lg border border-soft bg-bg p-3 pl-9 text-textDefault placeholder-text3 focus:border-primary focus:outline-none"
        />
      </div>
      </MobileFilterPanel>

      {groups.length === 0 ? (
        <div className="empty-state mt-6">
          No emails match these filters yet.
        </div>
      ) : (
        <>
          <div className="mt-6 flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={expandAll}
              aria-label="Expand all"
              title="Expand all"
              className="btn btn-outline btn-sm"
            >
              <ChevronsUpDown size={15} /> <span className="hidden sm:inline">Expand all</span>
            </button>
            <button
              type="button"
              onClick={collapseAll}
              aria-label="Collapse all"
              title="Collapse all"
              className="btn btn-outline btn-sm"
            >
              <ChevronsDownUp size={15} /> <span className="hidden sm:inline">Collapse all</span>
            </button>
            {failedEmails > 1 && (
              <form action={retryAllFailedEmails} className="inline">
                <button
                  type="submit"
                  aria-label={`Retry all failed, ${failedEmails} emails`}
                  title="Retry all failed"
                  className="inline-flex items-center gap-1.5 rounded-lg border border-primary/40 bg-primary/10 px-3 py-1.5 text-xs font-semibold text-primary transition-colors hover:bg-primary/20"
                >
                  <RotateCcw size={13} /> <span className="hidden sm:inline">Retry all failed ({failedEmails})</span>
                </button>
              </form>
            )}
            <span className="ml-auto text-xs font-mono text-text3">
              {groups.length} send{groups.length === 1 ? "" : "s"} shown
            </span>
          </div>

          <div className="mt-4 space-y-3">
            {groups.slice(0, visibleCount).map((group) => {
              const isExpanded = expandedKeys.has(group.key);
              const isGrouped = group.rows.length > 1;
              const hasFailure = group.rows.some(
                (row) => row.status !== "sent",
              );
              return (
                <article
                  key={group.key}
                  className="glass-panel overflow-hidden rounded-xl"
                >
                  <button
                    type="button"
                    onClick={() => toggleExpanded(group.key)}
                    aria-expanded={isExpanded}
                    className="flex min-h-[40px] w-full items-center gap-3 px-4 py-3.5 text-left transition-colors hover:bg-bg3/60"
                  >
                    <span
                      aria-hidden
                      className={`h-2.5 w-2.5 shrink-0 rounded-full ${
                        hasFailure ? "bg-danger" : "bg-success"
                      }`}
                    />
                    {hasFailure && (
                      <span className="shrink-0 rounded-full border border-danger/30 bg-danger/10 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-danger">
                        Failed
                      </span>
                    )}
                    <span className="min-w-0 flex-1">
                      <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <span className="inline-flex items-center rounded-full border border-soft bg-bg px-2.5 py-1 text-[10px] font-mono uppercase tracking-wider text-text3">
                          {formatType(group.type)}
                        </span>
                        <span className="min-w-0 flex-1 truncate text-sm font-bold text-textDefault">
                          {group.subject}
                        </span>
                      </span>
                      <span className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-text2">
                        {isGrouped ? (
                          <span>
                            {group.rows.length} recipients ·{" "}
                            {statusSummary(group.rows)}
                          </span>
                        ) : (
                          <span className="min-w-0 break-all">
                            {group.rows[0].recipient}
                          </span>
                        )}
                        <span className="shrink-0">{formatWhen(group.createdAt)}</span>
                      </span>
                    </span>
                    <ChevronDown
                      size={18}
                      className={`shrink-0 text-text3 transition-transform ${
                        isExpanded ? "rotate-180" : ""
                      }`}
                    />
                  </button>

                  {isExpanded && (
                    <div className="border-t border-soft px-4 py-4 sm:px-5">
                      <ul className="space-y-3">
                        {group.rows.map((row) => (
                          <li
                            key={row.id}
                            className="rounded-lg border border-soft bg-bg px-3 py-2.5"
                          >
                            <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
                              <span className="min-w-0 flex-1 break-all text-sm text-textDefault">
                                {row.recipient}
                              </span>
                              {recordHrefFor(row) && (
                                <a
                                  href={recordHrefFor(row) as string}
                                  className="shrink-0 text-xs font-semibold text-primary hover:underline"
                                >
                                  View record →
                                </a>
                              )}
                              {row.status === "sent" ? (
                                <span className="inline-flex items-center rounded-full border border-primary/30 bg-primary/10 px-2.5 py-1 text-[10px] font-mono uppercase tracking-wider text-primary">
                                  Sent
                                </span>
                              ) : (
                                <span className="inline-flex items-center rounded-full border border-danger/30 bg-danger/10 px-2.5 py-1 text-[10px] font-mono uppercase tracking-wider text-danger">
                                  Failed
                                </span>
                              )}
                            </span>
                            {row.resend_id && (
                              <span className="mt-1 flex items-center gap-2 break-all font-mono text-[11px] text-text3">
                                <span className="min-w-0 break-all">{row.resend_id}</span>
                                <button
                                  type="button"
                                  onClick={async (e) => {
                                    e.stopPropagation();
                                    try {
                                      await navigator.clipboard.writeText(row.resend_id as string);
                                      toast.success("Resend ID copied.");
                                    } catch {
                                      toast.error("Could not copy the Resend ID.");
                                    }
                                  }}
                                  className="shrink-0 rounded border border-soft px-1.5 py-0.5 font-sans text-[10px] font-semibold text-text2 hover:border-primary hover:text-primary"
                                >
                                  Copy
                                </button>
                              </span>
                            )}
                            {row.status === "failed" && row.error && (
                              <span className="mt-1 block break-words text-xs text-danger">
                                {row.error}
                              </span>
                            )}
                            {row.status === "failed" && (
                              <span className="mt-2 block">
                                {row.retryable ? (
                                  <form action={retryEmailLog} className="inline">
                                    <input type="hidden" name="log_id" value={row.id} />
                                    <button
                                      type="submit"
                                      aria-label="Retry send"
                                      title="Retry send"
                                      className="inline-flex items-center gap-1.5 rounded-lg border border-primary/40 bg-primary/10 px-3 py-1.5 text-xs font-semibold text-primary transition-colors hover:bg-primary/20"
                                    >
                                      <RotateCcw size={13} /> <span className="hidden sm:inline">Retry send</span>
                                    </button>
                                  </form>
                                ) : (
                                  <span className="text-xs text-text3">
                                    {row.retryReason ??
                                      "This email cannot be retried."}
                                  </span>
                                )}
                              </span>
                            )}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </article>
              );
            })}
          </div>

          {groups.length > visibleCount && (
            <button
              type="button"
              onClick={() => setVisibleCount((c) => c + 100)}
              className="btn btn-outline mt-4 w-full"
            >
              Show more ({groups.length - visibleCount} remaining)
            </button>
          )}
        </>
      )}
    </div>
  );
}
