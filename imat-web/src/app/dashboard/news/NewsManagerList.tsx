"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { ArrowRight, Calendar, Check, Clock, Edit3, Globe, ImageOff, Lock, Megaphone, Play, Search, Star, X } from "lucide-react";
import { format } from "date-fns";
import { getAnnouncementHref } from "@/lib/news";
import optimizeCloudinaryUrl from "@/lib/cloudinary";
import DeleteAnnouncementButton from "./DeleteAnnouncementButton";
import FilterChips from "@/components/list/FilterChips";
import MobileFilterPanel from "@/components/ui/MobileFilterPanel";
import EmptyState from "@/components/ui/EmptyState";
import ConfirmDialog from "@/components/ui/ConfirmDialog";
import ReturnedBadge from "@/components/lastVisit/ReturnedBadge";
import { markdownToPlainText } from "@/lib/markdown";
import { useListUrlState } from "@/lib/useListUrlState";

type AnnouncementRow = {
  id: string;
  slug: string | null;
  title: string;
  body: string | null;
  visibility: "public" | "members_only";
  published_at: string | null;
  updated_at: string;
  image_url: string | null;
  is_pinned?: boolean | null;
  topic: string | null;
  excerpt: string | null;
  status: "draft" | "pending_approval" | "published" | null;
  video_url: string | null;
  scheduled_at: string | null;
  author_id: string | null;
  submitted_by: string | null;
  reviewed_by: string | null;
  review_note: string | null;
  author: { full_name: string | null } | null;
};

type ServerAction = (formData: FormData) => void | Promise<void>;

/**
 * The manager list. Controls render only when the viewer can actually use
 * them — the server actions redirect everyone else, so showing the buttons
 * to them only looks like a hole:
 * - Set Public / Set Internal / Pin: approvers and content editors.
 * - Delete: president, admins and owner only — the announcements RLS
 *   DELETE policy allows no one else.
 * - Edit: approvers, content editors, and the author of an unpublished item
 *   (the editor gate lets authors edit their own drafts and pending items).
 * Everyone sees "View public page" on published items.
 */
function NewsExcerpt({ excerpt, body }: { excerpt: string | null; body: string | null }) {
  const [expanded, setExpanded] = useState(false);
  const text = excerpt?.trim() || markdownToPlainText(body ?? "").slice(0, 400);
  if (!text) return null;
  const long = text.length > 180;
  return (
    <p className="mt-2 text-sm text-text2">
      {expanded || !long ? text : `${text.slice(0, 180)}…`}
      {long && (
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="ml-1 font-semibold text-primary hover:underline"
        >
          {expanded ? "Show less" : "Read more"}
        </button>
      )}
    </p>
  );
}

export default function NewsManagerList({
  items,
  isApprover,
  canManage,
  canDelete,
  userId,
  pinningAvailable,
  toggleAnnouncementVisibility,
  togglePinnedAnnouncement,
  deleteAnnouncement,
  approveAnnouncement,
  rejectAnnouncement,
  publishScheduledAnnouncementNow,
  cancelScheduledBroadcast,
}: {
  items: AnnouncementRow[];
  isApprover: boolean;
  canManage: boolean;
  canDelete: boolean;
  userId: string;
  pinningAvailable: boolean;
  toggleAnnouncementVisibility: ServerAction;
  togglePinnedAnnouncement: ServerAction;
  deleteAnnouncement: ServerAction;
  approveAnnouncement: ServerAction;
  rejectAnnouncement: ServerAction;
  publishScheduledAnnouncementNow: ServerAction;
  cancelScheduledBroadcast: ServerAction;
}) {
  // Search + status live in the URL (?q=&status=) so Back, refresh, and a
  // shared link restore the list. "Mine only" (?mine=1) isolates the
  // author's own drafts, pending and published items.
  const [urlFilters, updateUrlFilters, resetUrlFilters] = useListUrlState(
    { q: "", status: "all", mine: "" },
    { allowed: { status: ["all", "draft", "scheduled", "pending_approval", "published"], mine: ["1"] } },
  );
  const activeStatus = urlFilters.status;
  const setActiveStatus = (value: string) => updateUrlFilters({ status: value });
  const query = urlFilters.q;
  const setQuery = (value: string) => updateUrlFilters({ q: value });
  const mineOnly = urlFilters.mine === "1";
  const setMineOnly = (value: boolean) => updateUrlFilters({ mine: value ? "1" : "" });
  const [confirmPublish, setConfirmPublish] = useState<AnnouncementRow | null>(null);

  const searched = useMemo(() => {
    const q = query.trim().toLowerCase();
    const mineFiltered = mineOnly ? items.filter((item) => item.author_id === userId) : items;
    if (!q) return mineFiltered;
    return mineFiltered.filter((item) =>
      `${item.title} ${item.excerpt ?? ""} ${item.topic ?? ""} ${item.author?.full_name ?? ""}`
        .toLowerCase()
        .includes(q),
    );
  }, [items, query, mineOnly, userId]);

  const statusCounts = useMemo(() => {
    const counts: Record<string, number> = {
      all: searched.length,
      draft: 0,
      pending_approval: 0,
      published: 0,
      scheduled: 0,
    };
    for (const item of searched) {
      if (item.status && counts[item.status] !== undefined) counts[item.status] += 1;
      if (item.status === "draft" && item.scheduled_at) counts.scheduled += 1;
    }
    return counts;
  }, [searched]);

  const visibleItems = useMemo(
    () =>
      activeStatus === "all"
        ? searched
        : activeStatus === "scheduled"
          ? searched.filter((item) => item.status === "draft" && item.scheduled_at)
          : searched.filter((item) => item.status === activeStatus),
    [searched, activeStatus],
  );

  if (items.length === 0) {
    return (
      <EmptyState
        icon={Megaphone}
        title="No broadcasts yet"
        body="Write the first announcement — a convocation note, a maintenance update, or campus news."
        action={
          <Link href="/dashboard/campaigns/new" className="text-sm font-semibold text-primary hover:underline">
            Write a broadcast
          </Link>
        }
      />
    );
  }

  return (
    <>
      <MobileFilterPanel
        badge={
          (activeStatus !== "all" ? 1 : 0) +
          (query.trim() ? 1 : 0) +
          (mineOnly ? 1 : 0)
        }
        summary={
          <span className="text-xs font-normal text-text3">
            {visibleItems.length} shown
          </span>
        }
      >
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <FilterChips
          chips={[
            { id: "all", label: "All", count: statusCounts.all },
            { id: "draft", label: "Draft", count: statusCounts.draft },
            { id: "scheduled", label: "Scheduled", count: statusCounts.scheduled },
            { id: "pending_approval", label: "Pending approval", count: statusCounts.pending_approval },
            { id: "published", label: "Published", count: statusCounts.published },
          ]}
          activeId={activeStatus}
          onChange={setActiveStatus}
          ariaLabel="Filter broadcasts by status"
        />
        <button
          type="button"
          onClick={() => setMineOnly(!mineOnly)}
          aria-pressed={mineOnly}
          className={`shrink-0 rounded-lg border px-3 py-1.5 text-xs font-bold transition-colors ${mineOnly ? "border-primary bg-primary/10 text-primary" : "border-soft bg-bg text-textDefault hover:border-primary"}`}
        >
          Mine only
        </button>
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
          placeholder="Search title, excerpt, topic, or author…"
          aria-label="Search broadcasts by title, excerpt, topic, or author"
          className="w-full rounded-lg border border-soft bg-bg p-3 pl-9 text-textDefault placeholder-text3 focus:border-primary focus:outline-none"
        />
      </div>
      </MobileFilterPanel>

      {visibleItems.length === 0 ? (
        <EmptyState
          icon={Search}
          title="No broadcasts match"
          body="Try a different search or status filter."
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
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {visibleItems.map((item) => {
            const isAuthor = item.author_id === userId;
            const canEditItem =
              isApprover || canManage || (isAuthor && item.status !== "published");
            return (
            <article key={item.id} id={`announcement-${item.id}`} className="glass-panel scroll-mt-24 rounded-xl p-4 sm:p-6 shadow-lg shadow-black/5">
              <div className="flex items-start justify-between gap-4 mb-4">
                <div>
                  <div className="mb-3 flex flex-wrap items-center gap-2">
                    {/* Visibility and status are different things: a draft is not
                        public yet, even when it will be public once published. */}
                    {item.status !== "draft" && (
                      <div className="inline-flex items-center gap-2 rounded-full border border-soft bg-bg px-2.5 py-1 text-[10px] font-mono uppercase tracking-wider text-text3">
                        {item.visibility === "public" ? "Public" : "Members Only"}
                      </div>
                    )}
                    {item.status === "draft" && (
                      <div className="inline-flex items-center gap-2 rounded-full border border-soft bg-bg px-2.5 py-1 text-[10px] font-mono uppercase tracking-wider text-text3">
                        {item.visibility === "public" ? "Public on publish" : "Members only on publish"}
                      </div>
                    )}
                    {item.status === "draft" && (
                      <div className="inline-flex items-center gap-2 rounded-full border border-warning/40 bg-warning/10 px-2.5 py-1 text-[10px] font-mono uppercase tracking-wider text-warning">
                        Draft
                      </div>
                    )}
                    {item.status === "draft" && item.scheduled_at && (
                      <div className="inline-flex items-center gap-1 rounded-full border border-primary/40 bg-primary/10 px-2.5 py-1 text-[10px] font-mono uppercase tracking-wider text-primary">
                        <Clock size={12} /> Scheduled · {format(new Date(item.scheduled_at), "MMM d, yyyy h:mm a")}
                      </div>
                    )}
                    {item.status === "pending_approval" && (
                      <div className="inline-flex items-center gap-2 rounded-full border border-warning/40 bg-warning/10 px-2.5 py-1 text-[10px] font-mono uppercase tracking-wider text-warning">
                        Pending approval
                      </div>
                    )}
                    {item.topic && (
                      <div className="inline-flex items-center gap-2 rounded-full border border-accent/40 bg-accent/10 px-2.5 py-1 text-[10px] font-mono uppercase tracking-wider text-accent">
                        {item.topic}
                      </div>
                    )}
                    {item.is_pinned && (
                      <div className="inline-flex items-center gap-1 rounded-full border border-accent/40 bg-accent/10 px-2.5 py-1 text-[10px] font-mono uppercase tracking-wider text-accent">
                        <Star size={12} /> Pinned
                      </div>
                    )}
                    {(item.status === "draft" || item.status === "pending_approval") && item.review_note && (
                      <ReturnedBadge />
                    )}
                  </div>
                  <h2 className="text-xl font-bold text-textDefault line-clamp-2">{item.title}</h2>
                  <NewsExcerpt excerpt={item.excerpt} body={item.body} />
                  {(item.status === "draft" || item.status === "pending_approval") && item.review_note && (
                    <p className="mt-3 rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-sm text-textDefault">
                      <span className="font-semibold">Returned for changes: </span>
                      {item.review_note}
                    </p>
                  )}
                </div>
                <div className="h-24 w-24 shrink-0 overflow-hidden rounded-xl border border-soft bg-bg">
                  {item.image_url ? (
                    <Image
                      src={item.image_url && item.image_url.includes('res.cloudinary.com') ? optimizeCloudinaryUrl(item.image_url, { width: 256 }) : item.image_url}
                      alt={item.title}
                      width={96}
                      height={96}
                      unoptimized
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div className="flex h-full w-full flex-col items-center justify-center gap-1 px-2 text-center text-text3">
                      <ImageOff size={18} />
                      <span className="text-[10px] leading-tight">No cover image</span>
                    </div>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-4 text-xs font-mono text-text3 border-t border-soft pt-4 mt-4">
                <span className="inline-flex items-center gap-2"><Calendar size={14} /> {item.published_at ? `Published ${format(new Date(item.published_at), "MMM d, yyyy")}` : "Not published yet"}</span>
                <span>Updated {format(new Date(item.updated_at), "MMM d, yyyy")}</span>
                {item.video_url && (
                  <span className="inline-flex items-center gap-1 text-primary"><Play size={12} /> Video</span>
                )}
              </div>

              <div className="mt-3 text-sm text-text2">
                By {item.author?.full_name ?? "IMAT Official"}
              </div>

              {item.status === "pending_approval" && isApprover && (
                <div className="mt-4 space-y-3 rounded-xl border border-warning/40 bg-warning/5 p-4">
                  <p className="text-sm font-semibold text-textDefault">Waiting for your approval — publishing notifies members and sends the announcement email.</p>
                  <div className="flex flex-wrap gap-2">
                    <form action={approveAnnouncement}>
                      <input type="hidden" name="announcement_id" value={item.id} />
                      <button type="submit" aria-label="Approve and publish" title="Approve & publish" className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-white hover:brightness-110 transition-colors">
                        <Check size={16} /> <span className="hidden sm:inline">Approve & publish</span>
                      </button>
                    </form>
                  </div>
                  <form action={rejectAnnouncement} className="space-y-2">
                    <input type="hidden" name="announcement_id" value={item.id} />
                    <label htmlFor={`reject-note-${item.id}`} className="block text-xs font-mono uppercase tracking-wider text-text3">
                      Return for changes — short note for the author (required)
                    </label>
                    <textarea
                      id={`reject-note-${item.id}`}
                      name="review_note"
                      required
                      maxLength={500}
                      rows={2}
                      placeholder="e.g. Check the graduand total — the VC briefing says 4,212."
                      className="field min-h-[56px] resize-y"
                    />
                    <button type="submit" aria-label="Reject — back to draft" title="Reject — back to draft" className="inline-flex items-center gap-2 rounded-lg border border-danger/40 bg-danger/10 px-4 py-2 text-sm font-semibold text-danger hover:bg-danger/20 transition-colors">
                      <X size={16} /> <span className="hidden sm:inline">Reject — back to draft</span>
                    </button>
                  </form>
                </div>
              )}
              {item.status === "pending_approval" && !isApprover && (
                <p className="mt-4 rounded-xl border border-soft bg-bg px-4 py-3 text-sm text-text2">
                  Waiting for an owner or admin to review this. You can still edit it — it stays in the queue.
                </p>
              )}

              {item.status === "draft" && item.scheduled_at && isApprover && (
                <div className="mt-4 space-y-3 rounded-xl border border-primary/40 bg-primary/5 p-4">
                  <p className="text-sm text-text2">
                    Scheduled to publish on {format(new Date(item.scheduled_at), "MMMM d, yyyy 'at' h:mm a")} — it goes live by itself, with the usual member notifications and email.
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <form action={publishScheduledAnnouncementNow}>
                      <input type="hidden" name="announcement_id" value={item.id} />
                      <button type="submit" aria-label="Publish now" title="Publish now" className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-white hover:brightness-110 transition-colors">
                        <Check size={16} /> <span className="hidden sm:inline">Publish now</span>
                      </button>
                    </form>
                    <form action={cancelScheduledBroadcast}>
                      <input type="hidden" name="announcement_id" value={item.id} />
                      <button type="submit" aria-label="Cancel schedule" title="Cancel schedule" className="inline-flex items-center gap-2 rounded-lg border border-soft px-4 py-2 text-sm font-semibold text-text3 hover:border-text3 hover:text-textDefault transition-colors">
                        <X size={16} /> <span className="hidden sm:inline">Cancel schedule</span>
                      </button>
                    </form>
                  </div>
                </div>
              )}

              {canManage && (
                <div className="mt-4 flex flex-wrap gap-2">
                  {pinningAvailable && item.status === "published" && (
                    <form action={togglePinnedAnnouncement}>
                      <input type="hidden" name="announcement_id" value={item.id} />
                      <input type="hidden" name="should_pin" value={String(!item.is_pinned)} />
                      <button
                        type="submit"
                        aria-label={item.is_pinned ? "Unpin" : "Pin to top"}
                        title={item.is_pinned ? "Remove this broadcast from the top of the newsroom" : "Pin this broadcast to the top of the newsroom"}
                        className={`inline-flex items-center rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
                          item.is_pinned
                            ? "border-accent bg-accent/10 text-accent"
                            : "border-soft text-text3 hover:border-accent/40 hover:text-accent"
                        }`}
                      >
                        <Star size={14} className="mr-1 sm:mr-0" />
                        <span className="hidden sm:inline">{item.is_pinned ? "Unpin" : "Pin to top"}</span>
                      </button>
                    </form>
                  )}
                  <button
                    type="button"
                    onClick={() => setConfirmPublish(item)}
                    title={
                      item.visibility === "public" && item.status !== "draft"
                        ? "Already public"
                        : item.status === "draft"
                          ? "Publish this draft to the public newsroom"
                          : item.status === "pending_approval"
                            ? "Approve and publish this broadcast to the public newsroom"
                            : "Make this broadcast public"
                    }
                    className={`inline-flex items-center rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
                      item.visibility === "public"
                        ? "border-primary bg-primary/10 text-primary"
                        : "border-soft text-text3 hover:border-primary/40 hover:text-primary"
                    }`}
                    disabled={item.visibility === "public" && item.status !== "draft"}
                    aria-label="Set public"
                  >
                    <Globe size={14} /> <span className="hidden sm:inline">Set Public</span>
                  </button>
                  <form action={toggleAnnouncementVisibility}>
                    <input type="hidden" name="announcement_id" value={item.id} />
                    <input type="hidden" name="visibility" value="members_only" />
                    <button
                      type="submit"
                      aria-label="Set internal"
                      title={item.visibility === "members_only" ? "Already members-only" : "Move this broadcast to members-only"}
                      className={`inline-flex items-center rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
                        item.visibility === "members_only"
                          ? "border-warning bg-warning/10 text-warning"
                          : "border-soft text-text3 hover:border-warning/40 hover:text-warning"
                      }`}
                      disabled={item.visibility === "members_only"}
                    >
                      <Lock size={14} /> <span className="hidden sm:inline">Set Internal</span>
                    </button>
                  </form>
                </div>
              )}

              <div className="mt-6 flex flex-wrap gap-3">
                {canEditItem && (
                  <Link href={`/dashboard/news/${item.slug ?? item.id}`} aria-label="Edit broadcast" title="Edit" className="inline-flex items-center gap-2 rounded-lg border border-soft px-4 py-2 text-sm font-semibold text-textDefault hover:border-primary hover:text-primary transition-colors">
                    <Edit3 size={16} /> <span className="hidden sm:inline">Edit</span>
                  </Link>
                )}
                {item.status === "published" && item.visibility === "public" && (
                  <Link href={getAnnouncementHref(item.slug ?? item.id)} aria-label="View public page" title="View public page" className="inline-flex items-center gap-2 rounded-lg border border-soft px-4 py-2 text-sm font-semibold text-text3 hover:border-text3 hover:text-textDefault transition-colors">
                    <span className="hidden sm:inline">View public page</span> <ArrowRight size={16} />
                  </Link>
                )}
                {item.status === "published" && item.visibility === "members_only" && (
                  <span className="inline-flex items-center gap-2 rounded-lg border border-soft px-4 py-2 text-sm text-text3">
                    Members only — no public page
                  </span>
                )}
                {canDelete && (
                  <DeleteAnnouncementButton
                    announcementId={item.id}
                    title={item.title}
                    deleteAction={deleteAnnouncement}
                  />
                )}
              </div>
            </article>
            );
          })}
        </div>
      )}
      <ConfirmDialog
        open={confirmPublish !== null}
        title="Publish this broadcast?"
        description={
          confirmPublish
            ? `“${confirmPublish.title}” will go live in the public newsroom and members will be notified by email.`
            : ""
        }
        confirmLabel="Yes, publish"
        onConfirm={async () => {
          if (!confirmPublish) return;
          const formData = new FormData();
          formData.set("announcement_id", confirmPublish.id);
          formData.set("visibility", "public");
          setConfirmPublish(null);
          await toggleAnnouncementVisibility(formData);
        }}
        onClose={() => setConfirmPublish(null)}
      />
    </>
  );
}
