"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import {
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronsDownUp,
  ChevronsUpDown,
  Eye,
  FileText,
  Megaphone,
  Search,
} from "lucide-react";
import { formatDistanceToNow } from "date-fns";
import FilterChips from "@/components/list/FilterChips";
import MobileFilterPanel from "@/components/ui/MobileFilterPanel";
import ArticleBody from "@/components/news/ArticleBody";
import { parseVideoUrl } from "@/lib/video";
import optimizeCloudinaryUrl from "@/lib/cloudinary";
import type { ApprovalKind } from "@/lib/approvals/decide";
import { useListUrlState } from "@/lib/useListUrlState";

export type QueueItem = {
  kind: ApprovalKind;
  id: string;
  title: string;
  excerpt: string;
  detail: string;
  authorName: string;
  updatedAt: string;
  managerHref: string;
  // Full content, loaded with the queue so expanding a row never leaves it.
  body?: string;
  imageUrl?: string | null;
  videoUrl?: string | null;
  // Wiki: Markdown when the page was written with the Markdown editor,
  // contentLines as the fallback for legacy TipTap-JSON rows.
  markdown?: string | null;
  contentLines?: string[];
  beforeImageUrl?: string | null;
  afterImageUrl?: string | null;
  beforeCaption?: string | null;
  afterCaption?: string | null;
  defect?: { id: string; title: string; status: string } | null;
  // Report: period + included-defect count, shown in the expanded row.
  reportMeta?: { periodStart: string; periodEnd: string; defectCount: number } | null;
};

type TypeFilter = "all" | ApprovalKind;

const TYPE_FILTERS: Array<{ id: TypeFilter; label: string }> = [
  { id: "all", label: "All" },
  { id: "announcement", label: "Broadcast" },
  { id: "wiki", label: "Wiki" },
  { id: "evidence", label: "Evidence" },
  { id: "report", label: "Report" },
];

const KIND_BADGE_CLASS: Record<ApprovalKind, string> = {
  announcement: "border-primary/40 bg-primary/10 text-primary",
  wiki: "border-accent/40 bg-accent/10 text-accent",
  evidence: "border-warning/40 bg-warning/10 text-warning",
  report: "border-success/40 bg-success/10 text-success",
};

const KIND_LABEL: Record<ApprovalKind, string> = {
  announcement: "Broadcast",
  wiki: "Wiki",
  evidence: "Evidence",
  report: "Report",
};

function cloudinaryUrl(url: string | null | undefined, width: number): string | null {
  if (!url) return null;
  return url.includes("res.cloudinary.com") ? optimizeCloudinaryUrl(url, { width }) : url;
}

function ExpandedContent({ item }: { item: QueueItem }) {
  if (item.kind === "announcement") {
    const image = cloudinaryUrl(item.imageUrl, 1200);
    const video = item.videoUrl ? parseVideoUrl(item.videoUrl) : null;
    return (
      <div className="space-y-5">
        {image ? (
          <div className="overflow-hidden rounded-xl border border-borderDark bg-bg">
            <Image
              src={image}
              alt={item.title}
              width={1200}
              height={675}
              unoptimized
              className="h-auto max-h-[52vh] w-full object-cover"
            />
          </div>
        ) : null}
        {video ? (
          <div className="overflow-hidden rounded-xl border border-borderDark bg-black">
            <div className="relative aspect-video w-full">
              <iframe
                src={video.embedUrl}
                title={`${item.title} — video`}
                className="absolute inset-0 h-full w-full"
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                allowFullScreen
              />
            </div>
          </div>
        ) : null}
        <ArticleBody markdown={item.body ?? ""} />
      </div>
    );
  }

  if (item.kind === "wiki") {
    if (item.markdown) {
      return <ArticleBody markdown={item.markdown} />;
    }
    const lines = item.contentLines ?? [];
    return (
      <div className="space-y-3">
        {lines.length > 0 ? (
          lines.map((line, index) => (
            <p key={index} className="text-sm leading-relaxed text-textDefault">
              {line}
            </p>
          ))
        ) : (
          <p className="text-sm italic text-text3">This page does not yet have content.</p>
        )}
      </div>
    );
  }

  if (item.kind === "report") {
    const meta = item.reportMeta;
    return (
      <div className="space-y-3">
        {item.excerpt ? <p className="text-sm leading-relaxed text-textDefault">{item.excerpt}</p> : null}
        {meta ? (
          <dl className="space-y-1 text-sm text-text2">
            <div className="flex gap-2">
              <dt className="w-24 shrink-0 font-semibold text-text3">Period</dt>
              <dd>{meta.periodStart} – {meta.periodEnd}</dd>
            </div>
            <div className="flex gap-2">
              <dt className="w-24 shrink-0 font-semibold text-text3">Defects</dt>
              <dd>{meta.defectCount} included in this report</dd>
            </div>
          </dl>
        ) : null}
        <p>
          <Link href={item.managerHref} className="text-sm font-semibold text-accent hover:text-accent2">
            Open the full report to check the PDF before deciding →
          </Link>
        </p>
      </div>
    );
  }

  const before = cloudinaryUrl(item.beforeImageUrl, 1200);
  const after = cloudinaryUrl(item.afterImageUrl, 1200);
  return (
    <div className="space-y-5">
      {item.excerpt ? <p className="text-sm leading-relaxed text-textDefault">{item.excerpt}</p> : null}
      <div className="grid gap-4 md:grid-cols-2">
        <figure className="space-y-2">
          <div className="overflow-hidden rounded-xl border border-borderDark bg-bg">
            {before ? (
              <Image
                src={before}
                alt={`${item.title} — before`}
                width={1200}
                height={900}
                unoptimized
                className="h-auto w-full object-cover"
              />
            ) : (
              <p className="p-6 text-sm text-text3">No before photo.</p>
            )}
          </div>
          <figcaption className="text-xs font-semibold uppercase tracking-wider text-text3">
            Before
            {item.beforeCaption ? (
              <span className="mt-0.5 block font-normal normal-case tracking-normal text-text2">
                {item.beforeCaption}
              </span>
            ) : null}
          </figcaption>
        </figure>
        <figure className="space-y-2">
          <div className="overflow-hidden rounded-xl border border-borderDark bg-bg">
            {after ? (
              <Image
                src={after}
                alt={`${item.title} — after`}
                width={1200}
                height={900}
                unoptimized
                className="h-auto w-full object-cover"
              />
            ) : (
              <p className="p-6 text-sm text-text3">No after photo yet.</p>
            )}
          </div>
          <figcaption className="text-xs font-semibold uppercase tracking-wider text-text3">
            After
            {item.afterCaption ? (
              <span className="mt-0.5 block font-normal normal-case tracking-normal text-text2">
                {item.afterCaption}
              </span>
            ) : null}
          </figcaption>
        </figure>
      </div>
      {item.defect ? (
        <p className="rounded-lg border border-soft bg-bg px-3 py-2 text-sm text-textDefault">
          Linked issue{" "}
          <Link
            href={`/issues/${item.defect.id}`}
            className="font-semibold text-accent hover:text-accent2"
          >
            {item.defect.id} — {item.defect.title}
          </Link>
        </p>
      ) : (
        <p className="text-sm text-text3">
          No linked defect.{" "}
          <Link href="/dashboard/evidence#evidence-${item.id}" className="font-semibold text-accent hover:text-accent2">
            Open the item in the evidence manager to link it →
          </Link>
        </p>
      )}
    </div>
  );
}

export default function ApprovalsList({
  items,
  approveApproval,
  rejectApproval,
}: {
  items: QueueItem[];
  approveApproval: (formData: FormData) => Promise<void>;
  rejectApproval: (formData: FormData) => Promise<void>;
}) {
  // Type + search live in the URL (?type=&q=) so Back, refresh, and a
  // shared link restore the queue.
  const [urlFilters, updateUrlFilters] = useListUrlState(
    { type: "all", q: "" },
    { allowed: { type: ["all", "announcement", "wiki", "evidence", "report"] } },
  );
  const activeType = urlFilters.type as TypeFilter;
  const setActiveType = (value: TypeFilter) => updateUrlFilters({ type: value });
  const query = urlFilters.q;
  const setQuery = (value: string) => updateUrlFilters({ q: value });
  const [expandedKeys, setExpandedKeys] = useState<Set<string>>(new Set());
  const [rejectNotes, setRejectNotes] = useState<Record<string, string>>({});

  const searched = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter((item) => {
      const haystack = `${item.title} ${item.authorName} ${item.excerpt} ${item.detail} ${item.body ?? ""} ${item.markdown ?? ""}`.toLowerCase();
      return haystack.includes(q);
    });
  }, [items, query]);

  const counts = useMemo(() => {
    const result: Record<TypeFilter, number> = { all: searched.length, announcement: 0, wiki: 0, evidence: 0, report: 0 };
    for (const item of searched) {
      result[item.kind] += 1;
    }
    return result;
  }, [searched]);

  const filtered = useMemo(
    () => (activeType === "all" ? searched : searched.filter((item) => item.kind === activeType)),
    [searched, activeType],
  );

  const keyOf = (item: QueueItem) => `${item.kind}-${item.id}`;

  // Advance to the next item after a decision: when an expanded item
  // disappears from the queue (approved/rejected, list revalidated), the
  // item now at that position opens automatically, so the reviewer keeps
  // moving down the queue instead of landing back at the top.
  const prevKeysRef = useRef<Set<string> | null>(null);
  useEffect(() => {
    const prevKeys = prevKeysRef.current;
    const nextKeys = new Set(filtered.map((item) => keyOf(item)));
    prevKeysRef.current = nextKeys;
    if (!prevKeys) return;
    for (const key of prevKeys) {
      if (expandedKeys.has(key) && !nextKeys.has(key)) {
        const index = [...prevKeys].indexOf(key);
        const nextItem = filtered[Math.min(index, filtered.length - 1)];
        setExpandedKeys(nextItem ? new Set([keyOf(nextItem)]) : new Set());
        break;
      }
    }
  }, [filtered, expandedKeys]);

  function toggleExpanded(item: QueueItem) {
    const key = keyOf(item);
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
    setExpandedKeys(new Set(filtered.map((item) => keyOf(item))));
  }

  function collapseAll() {
    setExpandedKeys(new Set());
  }

  return (
    <div>
      <MobileFilterPanel
        badge={
          (activeType !== "all" ? 1 : 0) +
          (query.trim() ? 1 : 0)
        }
        summary={
          <span className="text-xs font-normal text-text3">
            {filtered.length} of {items.length} waiting
          </span>
        }
      >
      {/* Type chips — counts reflect the current search. */}
      <FilterChips
        chips={TYPE_FILTERS.map((filter) => ({
          id: filter.id,
          label: filter.label,
          count: counts[filter.id],
        }))}
        activeId={activeType}
        onChange={(id) => setActiveType(id as TypeFilter)}
        ariaLabel="Filter approvals by type"
      />

      {/* Search — matches title or author name, works with the chips. */}
      <div className="relative mt-4">
        <Search
          size={16}
          className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-text3"
        />
        <input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search title, author, excerpt, or content…"
          aria-label="Search approvals by title, author, excerpt, or content"
          className="w-full rounded-lg border border-soft bg-bg py-2.5 pl-9 pr-3 text-sm text-textDefault placeholder:text-text3 focus:border-primary focus:outline-none"
        />
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-3">
        <p className="text-sm text-text2">
          {items.length === 0
            ? "Nothing waiting for approval."
            : `${filtered.length} of ${items.length} item${items.length === 1 ? "" : "s"} awaiting review`}
        </p>
        {items.length > 0 && (
          <div className="flex gap-2 text-sm">
            <button
              type="button"
              onClick={expandAll}
              aria-label="Expand all"
              title="Expand all"
              className="inline-flex items-center gap-1 font-semibold text-accent transition-colors hover:text-accent2"
            >
              <ChevronsUpDown size={15} /> <span className="hidden sm:inline">Expand all</span>
            </button>
            <span className="text-text3" aria-hidden>
              ·
            </span>
            <button
              type="button"
              onClick={collapseAll}
              aria-label="Collapse all"
              title="Collapse all"
              className="inline-flex items-center gap-1 font-semibold text-accent transition-colors hover:text-accent2"
            >
              <ChevronsDownUp size={15} /> <span className="hidden sm:inline">Collapse all</span>
            </button>
          </div>
        )}
      </div>
      </MobileFilterPanel>

      {items.length === 0 ? (
        <div className="empty-state mt-6">
          <CheckCircle2 size={28} className="mx-auto mb-3 text-text3" />
          <p className="font-bold text-textDefault">Nothing waiting for approval.</p>
          <p className="mt-1">New submissions from members will show up here.</p>
        </div>
      ) : filtered.length === 0 ? (
        <div className="empty-state mt-6">Nothing matches this filter — try another.</div>
      ) : (
        <div className="mt-6 grid gap-4">
          {filtered.map((item, index) => {
            const key = keyOf(item);
            const expanded = expandedKeys.has(key);
            const position = index + 1;
            // An empty wiki page has nothing to approve.
            const isEmptyWiki =
              item.kind === "wiki" &&
              !item.markdown?.trim() &&
              (!item.contentLines || item.contentLines.length === 0);
            const thumb =
              item.kind === "announcement"
                ? cloudinaryUrl(item.imageUrl, 200)
                : item.kind === "evidence"
                  ? cloudinaryUrl(item.beforeImageUrl, 200)
                  : null;
            return (
              <article
                key={key}
                className="glass-panel rounded-2xl p-5 shadow-lg shadow-black/5 md:p-6"
              >
                {/* Collapsed row: badge, title, summary, author, date. The
                    decision lives in the expanded row only — Approve used to
                    appear twice per card. */}
                <div className="flex flex-wrap items-start gap-3">
                  <button
                    type="button"
                    onClick={() => toggleExpanded(item)}
                    aria-expanded={expanded}
                    className="flex min-w-0 flex-1 items-start gap-3 text-left"
                  >
                    {thumb ? (
                      <Image
                        src={thumb}
                        alt=""
                        width={64}
                        height={48}
                        unoptimized
                        className="h-12 w-16 shrink-0 rounded-lg border border-soft object-cover"
                      />
                    ) : null}
                    <span
                      className={`mt-0.5 shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${KIND_BADGE_CLASS[item.kind]}`}
                    >
                      {KIND_LABEL[item.kind]}
                    </span>
                    <span className="min-w-0">
                      <span className="block truncate text-base font-bold text-textDefault">
                        {item.title}
                      </span>
                      {item.excerpt ? (
                        <span className="mt-0.5 block truncate text-sm text-text2">
                          {item.excerpt}
                        </span>
                      ) : null}
                      <span className="mt-0.5 block text-xs text-text3">
                        {item.authorName} · Waiting {formatDistanceToNow(new Date(item.updatedAt), { addSuffix: true })} · Item {position} of {filtered.length} ·{" "}
                        {item.kind === "announcement"
                          ? `Topic: ${item.detail}`
                          : item.kind === "report"
                            ? `Period: ${item.detail}`
                            : `Category: ${item.detail}`}
                      </span>
                    </span>
                    <ChevronDown
                      size={18}
                      className={`mt-1 shrink-0 text-text3 transition-transform ${expanded ? "rotate-180" : ""}`}
                    />
                  </button>
                  <div className="flex shrink-0 gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setExpandedKeys((prev) => new Set(prev).add(key));
                      }}
                      aria-label="Review this item"
                      title="Review"
                      className="inline-flex items-center gap-1.5 rounded-lg border border-danger/40 bg-danger/10 px-3 py-2 text-sm font-semibold text-danger transition-colors hover:bg-danger/20"
                    >
                      <Eye size={15} /> <span className="hidden sm:inline">Review</span>
                    </button>
                  </div>
                </div>

                <Link
                  href={item.managerHref}
                  className="mt-3 inline-flex items-center gap-2 text-sm font-semibold text-accent transition-colors hover:text-accent2"
                >
                  {item.kind === "announcement" ? (
                    <Megaphone size={15} />
                  ) : item.kind === "wiki" ? (
                    <BookOpen size={15} />
                  ) : (
                    <FileText size={15} />
                  )}
                  Open in manager
                </Link>

                {/* Expanded row: the full item, then the decision. */}
                {expanded && (
                  <div className="mt-5 space-y-5 border-t border-soft pt-5">
                    <ExpandedContent item={item} />
                    <div className="sticky bottom-3 space-y-3 rounded-xl border border-warning/40 bg-warning/5 p-4 shadow-lg shadow-black/10">
                      <p className="text-sm font-semibold text-textDefault">
                        Waiting for your approval — approving publishes this item.
                      </p>
                      {isEmptyWiki && (
                        <p role="alert" className="rounded-lg border border-danger/40 bg-danger/10 px-3 py-2 text-sm text-danger">
                          This page has no content yet — it cannot be approved. Reject it with a note so the author can write it.
                        </p>
                      )}
                      {item.kind === "evidence" && item.defect?.status !== "resolved" && (
                        <p role="alert" className="rounded-lg border border-danger/40 bg-danger/10 px-3 py-2 text-sm text-danger">
                          {item.defect
                            ? "The linked issue is not resolved yet — this evidence cannot be published until the issue is resolved."
                            : "This evidence is not linked to an issue yet — link it to a resolved issue before publishing."}
                        </p>
                      )}
                      <form action={approveApproval}>
                        <input type="hidden" name="kind" value={item.kind} />
                        <input type="hidden" name="item_id" value={item.id} />
                        <button
                          type="submit"
                          disabled={isEmptyWiki || (item.kind === "evidence" && item.defect?.status !== "resolved")}
                          title={
                            isEmptyWiki
                              ? "This page has no content to approve"
                              : item.kind === "evidence" && item.defect?.status !== "resolved"
                                ? "The linked issue must be resolved before this evidence can be published"
                                : "Approve and publish this item"
                          }
                          className="w-full rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-blue-500 disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          Approve &amp; publish
                        </button>
                      </form>
                      <form action={rejectApproval} className="space-y-2">
                        <input type="hidden" name="kind" value={item.kind} />
                        <input type="hidden" name="item_id" value={item.id} />
                        <label htmlFor={`reject-note-${key}`} className="block text-xs font-mono uppercase tracking-wider text-text3">
                          Return for changes — short note for the author (required)
                        </label>
                        <textarea
                          id={`reject-note-${key}`}
                          name="review_note"
                          required
                          maxLength={500}
                          rows={2}
                          value={rejectNotes[key] ?? ""}
                          onChange={(event) =>
                            setRejectNotes((current) => ({ ...current, [key]: event.target.value }))
                          }
                          placeholder="e.g. Check the graduand total — the VC briefing says 4,212."
                          className="w-full rounded-lg border border-soft bg-bg px-3 py-2 text-sm text-textDefault focus:border-primary focus:outline-none"
                        />
                        <p className="text-right text-xs text-text3">{(rejectNotes[key] ?? "").length}/500</p>
                        <button
                          type="submit"
                          className="w-full rounded-lg border border-danger/40 bg-danger/10 px-4 py-2 text-sm font-semibold text-danger transition-colors hover:bg-danger/20"
                        >
                          Reject — back to draft
                        </button>
                      </form>
                    </div>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
