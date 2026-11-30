"use client";

import { useEffect, useMemo, useState } from "react";
import { createSupabaseClient } from "@/lib/supabase/client";
import { canEditContent } from "@/lib/access";
import {
  ANNOUNCEMENT_CARD_SELECT,
  ANNOUNCEMENT_CARD_SELECT_WITH_PIN,
  isMissingPinnedColumn,
  normalizeAnnouncementAuthor,
} from "@/lib/announcements";
import optimizeCloudinaryUrl from "@/lib/cloudinary";
import { Breadcrumbs } from "@/components/layout/Breadcrumbs";
import { format } from "date-fns";
import Image from "next/image";
import Link from "next/link";
import { ArrowRight, Calendar, Megaphone, Play, Search } from "lucide-react";
import NewsroomNotificationSettings from "./NewsroomNotificationSettings";
import FilterChips from "@/components/list/FilterChips";
import EmptyState from "@/components/ui/EmptyState";
import NotificationsHistoryPanel from "./NotificationsHistoryPanel";
import NewBadge from "@/components/lastVisit/NewBadge";
import { markdownToPlainText } from "@/lib/markdown";
import { useListUrlState } from "@/lib/useListUrlState";

// Same store the History panel keeps for guests — a card the visitor
// has opened reads as read here too, so read and unread cards look
// different instead of identical.
const SEEN_NEWS_STORAGE_KEY = "imat_news_seen_public_ids";

function loadSeenNewsIds(): Set<string> {
  if (typeof window === "undefined") return new Set();
  try {
    const raw = window.localStorage.getItem(SEEN_NEWS_STORAGE_KEY);
    if (!raw) return new Set();
    return new Set(JSON.parse(raw) as string[]);
  } catch {
    return new Set();
  }
}

function saveSeenNewsIds(ids: Set<string>) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(SEEN_NEWS_STORAGE_KEY, JSON.stringify(Array.from(ids).slice(-100)));
  } catch {
    // Storage unavailable — read state just does not persist.
  }
}

type Announcement = {
  id: string;
  slug: string | null;
  title: string;
  body: string;
  visibility: "public" | "members_only";
  published_at: string;
  image_url: string | null;
  is_pinned?: boolean | null;
  topic: string | null;
  excerpt: string | null;
  status: "draft" | "published" | null;
  video_url: string | null;
  author: { full_name: string | null } | null;
};

type RawAnnouncement = Omit<Announcement, "author"> & {
  author: { full_name: string | null } | { full_name: string | null }[] | null;
};

function normalizeAnnouncements(items: RawAnnouncement[]): Announcement[] {
  return items.map(normalizeAnnouncementAuthor);
}

export default function NewsroomClient() {
  const [newsItems, setNewsItems] = useState<Announcement[]>([]);
  const [role, setRole] = useState<string | null>(null);
  const [roleLoaded, setRoleLoaded] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  // Search + topic live in the URL (?q=&topic=) so Back, refresh, and a
  // shared link restore the list. Topics come from the loaded broadcasts,
  // so a topic in the URL that no longer exists falls back to All.
  const [urlFilters, updateUrlFilters, resetUrlFilters] = useListUrlState({ q: "", topic: "All" });
  const query = urlFilters.q;
  const setQuery = (value: string) => updateUrlFilters({ q: value });
  const activeTopic = urlFilters.topic;
  const setActiveTopic = (value: string) => updateUrlFilters({ topic: value });
  // Read state for the grid cards, from the same seen-IDs store the
  // History panel keeps.
  const [seenIds, setSeenIds] = useState<Set<string>>(new Set());
  // Main-content list: 9 cards at a time with "Show more", so the page
  // never grows unboundedly as broadcasts are added.
  const [visibleCount, setVisibleCount] = useState(9);
  useEffect(() => {
    setSeenIds(loadSeenNewsIds());
  }, []);
  const markSeen = (id: string) => {
    setSeenIds((prev) => {
      if (prev.has(id)) return prev;
      const next = new Set(prev);
      next.add(id);
      saveSeenNewsIds(next);
      return next;
    });
  };

  useEffect(() => {
    let cancelled = false;

    const loadNewsroom = async () => {
      setLoading(true);
      setLoadError(null);

      const supabase = createSupabaseClient();
      const {
        data: { session },
      } = await supabase.auth.getSession();

      if (session?.user.id) {
        const { data: profile } = await supabase.from("users").select("role").eq("id", session.user.id).maybeSingle();
        if (!cancelled) {
          setRole(profile?.role ?? null);
        }
      }
      if (!cancelled) setRoleLoaded(true);

      const announcementQuery = supabase
        .from("announcements")
        .select(ANNOUNCEMENT_CARD_SELECT_WITH_PIN)
        .eq("status", "published")
        .order("is_pinned", { ascending: false })
        .order("published_at", { ascending: false });

      const pinnedResult = session
        ? await announcementQuery.in("visibility", ["public", "members_only"])
        : await announcementQuery.eq("visibility", "public");
      let data: unknown[] | null = pinnedResult.data;
      let error = pinnedResult.error;

      if (isMissingPinnedColumn(error)) {
        const fallbackQuery = supabase
          .from("announcements")
          .select(ANNOUNCEMENT_CARD_SELECT)
          .eq("status", "published")
          .order("published_at", { ascending: false });

        const fallback = session
          ? await fallbackQuery.in("visibility", ["public", "members_only"])
          : await fallbackQuery.eq("visibility", "public");

        data = fallback.data as unknown[] | null;
        error = fallback.error;
      }

      if (cancelled) return;

      if (error) {
        setLoadError(error.message);
        setNewsItems([]);
      } else {
        setNewsItems(normalizeAnnouncements((data ?? []) as unknown as RawAnnouncement[]));
      }

      setLoading(false);
    };

    void loadNewsroom();

    return () => {
      cancelled = true;
    };
  }, []);

  const topics = useMemo(
    () => ["All", ...Array.from(new Set(newsItems.map((item) => item.topic).filter((t): t is string => Boolean(t))))],
    [newsItems],
  );
  // A topic in a shared link that no longer exists (or was never a topic)
  // falls back to All instead of showing an empty list.
  const effectiveTopic = topics.includes(activeTopic) ? activeTopic : "All";
  const topicCounts = useMemo(() => {
    const counts: Record<string, number> = { All: newsItems.length };
    for (const item of newsItems) {
      if (item.topic) counts[item.topic] = (counts[item.topic] ?? 0) + 1;
    }
    return counts;
  }, [newsItems]);
  const visibleItems = useMemo(() => {
    const q = query.trim().toLowerCase();
    return newsItems.filter((item) => {
      if (effectiveTopic !== "All" && item.topic !== effectiveTopic) return false;
      if (!q) return true;
      return `${item.title} ${item.excerpt ?? ""} ${markdownToPlainText(item.body)} ${item.author?.full_name ?? ""}`
        .toLowerCase()
        .includes(q);
    });
  }, [newsItems, query, effectiveTopic]);

  // "Show more" resets when the search or topic changes.
  useEffect(() => {
    setVisibleCount(9);
  }, [query, effectiveTopic]);

  return (
    <div className="relative min-h-screen">
      <div className="mx-auto max-w-7xl border-b border-borderDark px-4 py-6 sm:px-6">
        <Breadcrumbs className="mb-4" />
      </div>

      <div className="border-b border-borderDark py-10 sm:py-20">
        <div className="mx-auto max-w-7xl px-4 sm:px-6">
          <div className="glass-panel space-y-6 rounded-xl px-5 py-6 sm:px-8 sm:py-10">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="inline-flex w-fit items-center gap-2 rounded-full border border-primary/20 bg-primary/10 px-3 py-1 font-mono text-sm uppercase tracking-wider text-primary">
                <Megaphone size={16} /> Official Broadcasts
              </div>
              <div className="flex flex-wrap items-center gap-3">
                {!roleLoaded ? (
                  <span aria-hidden className="invisible inline-flex items-center gap-2 rounded-full border px-4 py-2 text-xs font-semibold sm:text-sm">
                    Manage broadcasts
                  </span>
                ) : canEditContent(role) ? (
                  <Link href="/dashboard/news" className="inline-flex items-center gap-2 rounded-full border border-borderDark bg-bg2 px-4 py-2 text-xs font-semibold text-textDefault transition-colors hover:border-primary hover:text-primary sm:text-sm">
                    Manage broadcasts
                  </Link>
                ) : null}
                <NewsroomNotificationSettings />
              </div>
            </div>
            <h1 className="max-w-3xl text-4xl font-bold leading-tight text-textDefault md:text-5xl">
              Advocacy Campaigns & Campus Updates
            </h1>
            <p className="max-w-2xl text-lg leading-relaxed text-text2">
              Stay informed on the latest infrastructure developments, official reports, and student advocacy efforts driven by IMAT across the FUTA campus.
            </p>
          </div>
        </div>
      </div>

      <div className="mx-auto max-w-7xl px-4 pb-24 pt-10 sm:px-6 sm:pt-16">
        {!loading && !loadError && newsItems.length > 0 && (
          <div className="mb-8 space-y-4">
            <div className="relative">
              <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-text3" />
              <input
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search broadcasts by title, text, or author…"
                aria-label="Search broadcasts"
                className="w-full rounded-lg border border-soft bg-bg2 p-3 pl-9 text-textDefault placeholder-text3 focus:border-primary focus:outline-none"
              />
            </div>
            {topics.length > 1 && (
              <FilterChips
                chips={topics.map((topic) => ({
                  id: topic,
                  label: topic,
                  count: topicCounts[topic] ?? 0,
                }))}
                activeId={effectiveTopic}
                onChange={setActiveTopic}
                ariaLabel="Filter broadcasts by topic"
              />
            )}
          </div>
        )}
        {loading ? (
          <div className="grid grid-cols-1 gap-8 md:grid-cols-2 lg:grid-cols-3">
            {Array.from({ length: 6 }).map((_, index) => (
              <div key={index} className="h-[28rem] animate-pulse rounded-xl border border-borderDark bg-bg2" />
            ))}
          </div>
        ) : loadError ? (
          <div className="glass-panel rounded-xl border border-borderDark border-dashed py-12 text-center">
            <Megaphone size={40} className="mx-auto mb-4 text-borderLit" />
            <h3 className="mb-2 text-xl font-bold text-textDefault">Unable to load broadcasts</h3>
            <p className="mx-auto max-w-sm text-sm text-text3">Something went wrong while loading the newsroom. Check your connection and try again.</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-4 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-white hover:brightness-110 transition-colors"
            >
              Try again
            </button>
          </div>
        ) : newsItems.length === 0 ? (
          <div className="glass-panel rounded-xl border border-borderDark border-dashed py-12 text-center">
            <Megaphone size={40} className="mx-auto mb-4 text-borderLit" />
            <h3 className="mb-2 text-xl font-bold text-textDefault">No active broadcasts</h3>
            <p className="mx-auto max-w-sm text-sm text-text3">Check back later for official announcements and structural health campaign updates.</p>
          </div>
        ) : visibleItems.length === 0 ? (
          <EmptyState
            icon={Search}
            title="No broadcasts match"
            body="Try a different search or topic."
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
          <>
          <div className="grid grid-cols-1 gap-8 md:grid-cols-2 lg:grid-cols-3">
            {visibleItems.slice(0, visibleCount).map((item) => {
              const authorName = item.author?.full_name ?? "IMAT Official";
              const isRead = seenIds.has(item.id);
              return (
                <Link
                  key={item.id}
                  href={`/newsroom/${item.slug ?? item.id}`}
                  onClick={() => markSeen(item.id)}
                  className={`group glass-panel flex flex-col overflow-hidden rounded-xl transition-all duration-300 hover:border-primary hover:shadow-primary/5 ${
                    isRead ? "opacity-70" : ""
                  }`}
                >
                  <div className="relative aspect-[16/9] overflow-hidden bg-bg3">
                    {item.image_url ? (
                      <Image
                        src={item.image_url.includes("res.cloudinary.com") ? optimizeCloudinaryUrl(item.image_url) : item.image_url}
                        alt={`Cover photo for ${item.title}`}
                        fill
                        unoptimized
                        sizes="(max-width: 768px) 100vw, (max-width: 1200px) 50vw, 33vw"
                        className="object-cover transition-transform duration-500 group-hover:scale-105"
                      />
                    ) : (
                      <div className="flex h-full w-full flex-col items-center justify-center gap-2 bg-bg3 text-text3">
                        <Megaphone size={28} />
                        <span className="text-xs font-mono uppercase tracking-wider">No cover image</span>
                      </div>
                    )}
                  </div>
                  <div className="flex h-full flex-col bg-bg2 p-5 sm:p-8">
                    <div className="mb-4 flex items-center gap-2 font-mono text-[10px] uppercase tracking-widest text-text3">
                      <Calendar size={14} />
                      {format(new Date(item.published_at), "MMM d, yyyy")}
                    </div>

                    <h3 className="mb-4 line-clamp-3 text-xl font-bold text-textDefault transition-colors group-hover:text-primary">
                      {item.title}
                    </h3>

                    <div className="mb-4 flex flex-wrap items-center gap-2">
                      <NewBadge createdAt={item.published_at} />
                      {isRead && (
                        <span className="inline-flex w-fit items-center rounded-full border border-soft bg-bg2 px-2.5 py-1 font-mono text-[10px] uppercase tracking-wider text-text3">
                          Read
                        </span>
                      )}
                      {item.topic && (
                        <span className="inline-flex w-fit items-center rounded-full border border-accent/40 bg-accent/10 px-2.5 py-1 font-mono text-[10px] uppercase tracking-wider text-accent">
                          {item.topic}
                        </span>
                      )}
                      {item.video_url && (
                        <span className="inline-flex w-fit items-center gap-1 rounded-full border border-primary/40 bg-primary/10 px-2.5 py-1 font-mono text-[10px] uppercase tracking-wider text-primary">
                          <Play size={12} /> Video
                        </span>
                      )}
                      {item.visibility === "members_only" && (
                        <span className="inline-flex w-fit items-center rounded-full border border-warning/40 bg-warning/10 px-2.5 py-1 font-mono text-[10px] uppercase tracking-wider text-warning">
                          Members Only
                        </span>
                      )}
                      {item.is_pinned && (
                        <span className="inline-flex w-fit items-center rounded-full border border-accent/40 bg-accent/10 px-2.5 py-1 font-mono text-[10px] uppercase tracking-wider text-accent">
                          Pinned
                        </span>
                      )}
                    </div>

                    <p className="mb-8 line-clamp-3 flex-grow text-sm text-text2">
                      {item.excerpt?.trim() || markdownToPlainText(item.body).slice(0, 180) || item.title}
                    </p>

                    <div className="mt-auto flex items-center justify-between border-t border-borderDark pt-6">
                      <div className="text-xs font-medium text-text3">By {authorName}</div>
                      <div className="flex items-center gap-1 text-sm font-bold text-primary transition-all duration-300 group-hover:translate-x-1">
                        Read <ArrowRight size={16} />
                      </div>
                    </div>
                  </div>
                </Link>
              );
            })}
          </div>
          {visibleItems.length > visibleCount && (
            <div className="mt-8 text-center">
              <button
                type="button"
                onClick={() => setVisibleCount((count) => count + 9)}
                className="btn-outline btn-sm"
              >
                Show more broadcasts ({visibleItems.length - visibleCount} remaining)
              </button>
            </div>
          )}
        </>
        )}
      </div>

      <NotificationsHistoryPanel />
    </div>
  );
}
