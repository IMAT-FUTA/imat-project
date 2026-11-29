"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { AlertTriangle, BookOpen, Camera, MapPin, Megaphone, SearchX, Users } from "lucide-react";
import { createSupabaseClient } from "@/lib/supabase/client";
import { getAnnouncementHref } from "@/lib/news";
import { STATUS_LABEL } from "@/lib/defects";
import { markdownToPlainText } from "@/lib/markdown";
import { CAMPUS_LANDMARKS } from "@/lib/landmarks";
import { toRoleLabel } from "@/lib/roleHierarchy";
import { useListUrlState } from "@/lib/useListUrlState";
import DefectStatusBadge from "@/components/defects/DefectStatusBadge";
import RoleBadge from "@/components/RoleBadge";
import { Breadcrumbs } from "@/components/layout/Breadcrumbs";
import { ExpandableSearch } from "@/components/ExpandableSearch";
import FilterChips from "@/components/list/FilterChips";
import EmptyState from "@/components/ui/EmptyState";

type DefectRow = {
  id: string;
  title: string;
  description: string | null;
  category: string;
  status: string;
  created_at: string;
  campus_zone_id: string | null;
  campus_zones: { name: string } | null;
};

type NewsRow = {
  id: string;
  slug: string | null;
  title: string;
  body: string | null;
  excerpt: string | null;
  topic: string | null;
  visibility: "public" | "members_only";
  published_at: string | null;
};

type WikiRow = {
  id: string;
  title: string;
  slug: string;
  category: string;
  updated_at: string;
  status: "draft" | "pending_approval" | "published" | null;
  content_markdown: string | null;
  author: { full_name: string } | null;
};

type EvidenceRow = {
  id: string;
  title: string;
  description: string | null;
  category: string;
  defect_id: string | null;
};

type MemberRow = {
  id: string;
  full_name: string;
  role: string;
  level: number | null;
  avatar_url: string | null;
};

const GROUP_LIMIT = 10;
const GROUP_STEP = 10;
const RECENT_SEARCHES_KEY = "imat_recent_searches";
const RECENT_SEARCHES_MAX = 8;

function readRecentSearches(): string[] {
  try {
    const raw = window.localStorage.getItem(RECENT_SEARCHES_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((entry): entry is string => typeof entry === "string") : [];
  } catch {
    return [];
  }
}

function queryWords(query: string): string[] {
  return query.trim().toLowerCase().split(/\s+/).filter(Boolean);
}

/** Every word must appear somewhere in the haystack (same substring approach as the per-list searches). */
function matches(haystack: string, words: string[]): boolean {
  const hay = haystack.toLowerCase();
  return words.every((word) => hay.includes(word));
}

/** A short slice of the text around the first query word, or a plain truncation. */
function snippet(text: string | null, words: string[], fallback: string): string {
  const source = (text ?? "").trim();
  if (!source) return fallback;
  const lower = source.toLowerCase();
  let idx = -1;
  for (const word of words) {
    const at = lower.indexOf(word);
    if (at >= 0 && (idx === -1 || at < idx)) idx = at;
  }
  if (idx === -1) {
    return source.length > 140 ? `${source.slice(0, 140).trimEnd()}…` : source;
  }
  const start = Math.max(0, idx - 60);
  const end = Math.min(source.length, idx + 80);
  return `${start > 0 ? "…" : ""}${source.slice(start, end).trim()}${end < source.length ? "…" : ""}`;
}

function formatDate(value: string | null): string {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

export default function SearchClient({ initialQuery }: { initialQuery: string }) {
  // The query and the active result type both live in the URL
  // (?q=&type=) so a filtered search is shareable and survives Back.
  const [urlFilters, updateUrlFilters] = useListUrlState(
    { q: initialQuery, type: "all" },
    {
      allowed: {
        type: ["all", "defects", "news", "wiki", "evidence", "members", "landmarks"],
      },
    },
  );
  const [query, setQuery] = useState(urlFilters.q || initialQuery);
  const [debouncedQuery, setDebouncedQuery] = useState(urlFilters.q || initialQuery);
  const [loading, setLoading] = useState(true);
  const [isMember, setIsMember] = useState(false);
  const [defects, setDefects] = useState<DefectRow[]>([]);
  const [news, setNews] = useState<NewsRow[]>([]);
  const [wiki, setWiki] = useState<WikiRow[]>([]);
  const [evidence, setEvidence] = useState<EvidenceRow[]>([]);
  const [defectTitles, setDefectTitles] = useState<Record<string, string>>({});
  const [members, setMembers] = useState<MemberRow[]>([]);
  // Per-group "Show more" state — each group grows by 10 at a time
  // instead of all groups expanding at once.
  const [groupLimits, setGroupLimits] = useState<Record<string, number>>({});
  // Recent searches are remembered on this device so a repeat search is
  // one tap instead of retyping.
  const [recentSearches, setRecentSearches] = useState<string[]>([]);

  useEffect(() => {
    setRecentSearches(readRecentSearches());
  }, []);

  // Debounce the input so a keystroke never fires a re-filter storm.
  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQuery(query), 300);
    return () => window.clearTimeout(timer);
  }, [query]);

  // Keep ?q= in sync so a search is shareable and survives a reload.
  // The finished query also joins the recent-searches list.
  useEffect(() => {
    const next = debouncedQuery.trim();
    updateUrlFilters({ q: next });
    if (next) {
      try {
        const updated = [next, ...readRecentSearches().filter((entry) => entry.toLowerCase() !== next.toLowerCase())].slice(0, RECENT_SEARCHES_MAX);
        window.localStorage.setItem(RECENT_SEARCHES_KEY, JSON.stringify(updated));
        setRecentSearches(updated);
      } catch {
        // Storage unavailable — search still works.
      }
    }
    // updateUrlFilters is intentionally not a dependency — the effect
    // only re-runs when the debounced query changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debouncedQuery]);

  useEffect(() => {
    let cancelled = false;

    const load = async () => {
      const supabase = createSupabaseClient();
      const {
        data: { session },
      } = await supabase.auth.getSession();
      const member = Boolean(session);
      if (!cancelled) setIsMember(member);

      // Same queries and filters as the list pages themselves, so the
      // search can never show a row the list page would hide. RLS does the
      // enforcing; the selects below deliberately never ask for reporter
      // contact columns or member emails.
      const defectsQuery = supabase
        .from("defects")
        .select("id, title, description, category, status, created_at, campus_zone_id, campus_zones(name)")
        .order("created_at", { ascending: false });
      const newsBase = supabase
        .from("announcements")
        .select("id, slug, title, body, excerpt, topic, visibility, published_at")
        .eq("status", "published")
        .order("published_at", { ascending: false });
      const newsQuery = member
        ? newsBase.in("visibility", ["public", "members_only"])
        : newsBase.eq("visibility", "public");
      const evidenceQuery = supabase
        .from("evidence_gallery")
        .select("id, title, description, category, defect_id")
        .eq("is_active", true)
        .eq("status", "published")
        .order("created_at", { ascending: false });
      const membersQuery = supabase
        .from("users")
        .select("id, full_name, role, level, avatar_url")
        .eq("status", "active")
        .limit(500);

      const [defectsRes, newsRes, evidenceRes, membersRes] = await Promise.all([
        defectsQuery,
        newsQuery,
        evidenceQuery,
        membersQuery,
      ]);

      if (cancelled) return;
      if (!defectsRes.error) setDefects((defectsRes.data ?? []) as unknown as DefectRow[]);
      if (!newsRes.error) setNews((newsRes.data ?? []) as unknown as NewsRow[]);
      if (!evidenceRes.error) {
        const rows = (evidenceRes.data ?? []) as unknown as EvidenceRow[];
        setEvidence(rows);
        const linkedIds = Array.from(new Set(rows.map((row) => row.defect_id).filter((id): id is string => Boolean(id))));
        if (linkedIds.length > 0) {
          const { data: linked } = await supabase.from("defects").select("id, title").in("id", linkedIds);
          if (cancelled) return;
          const byId: Record<string, string> = {};
          for (const row of (linked ?? []) as Array<{ id: string; title: string }>) byId[row.id] = row.title;
          setDefectTitles(byId);
        }
      }
      if (!membersRes.error) setMembers((membersRes.data ?? []) as unknown as MemberRow[]);

      // Wiki rows are members-only by RLS (anon sees none), so don't even
      // ask when signed out. Members get what RLS allows: published pages,
      // their own drafts/pending, everything for approvers.
      if (member) {
        const { data, error } = await supabase
          .from("wiki_pages")
          .select("id, title, slug, category, updated_at, status, content_markdown, author:users!wiki_pages_author_id_fkey(full_name)")
          .order("updated_at", { ascending: false });
        if (!cancelled && !error) setWiki((data ?? []) as unknown as WikiRow[]);
      }

      if (!cancelled) setLoading(false);
    };

    void load();
    return () => {
      cancelled = true;
    };
  }, []);

  const words = useMemo(() => queryWords(debouncedQuery), [debouncedQuery]);

  const defectResults = useMemo(() => {
    if (words.length === 0) return [];
    return defects.filter((item) =>
      matches(
        `${item.id} ${item.title} ${item.description ?? ""} ${item.category} ${STATUS_LABEL[item.status] ?? item.status} ${item.campus_zones?.name ?? ""}`,
        words
      )
    );
  }, [defects, words]);

  const newsResults = useMemo(() => {
    if (words.length === 0) return [];
    return news.filter((item) =>
      matches(`${item.title} ${item.body ?? ""} ${item.excerpt ?? ""} ${item.topic ?? ""}`, words)
    );
  }, [news, words]);

  const wikiResults = useMemo(() => {
    if (words.length === 0) return [];
    return wiki.filter((item) =>
      matches(
        `${item.title} ${item.category} ${item.author?.full_name ?? ""} ${markdownToPlainText(item.content_markdown ?? "")}`,
        words
      )
    );
  }, [wiki, words]);

  const evidenceResults = useMemo(() => {
    if (words.length === 0) return [];
    return evidence.filter((item) =>
      matches(
        `${item.title} ${item.description ?? ""} ${item.category} ${item.defect_id ? defectTitles[item.defect_id] ?? "" : ""}`,
        words
      )
    );
  }, [evidence, words, defectTitles]);

  const memberResults = useMemo(() => {
    if (words.length === 0) return [];
    // Typing "field officer" (with a space) matches the display label
    // too, not just the stored field_officer slug.
    return members.filter((item) =>
      matches(`${item.full_name} ${item.role} ${toRoleLabel(item.role)}`, words),
    );
  }, [members, words]);

  // Campus landmarks are indexed too — "SAAT" or "Abiola" now finds the
  // place and deep-links to it on the map.
  const landmarkResults = useMemo(() => {
    if (words.length === 0) return [];
    return CAMPUS_LANDMARKS.filter((landmark) =>
      matches(`${landmark.name} ${landmark.kind} ${landmark.zone} ${landmark.blurb}`, words),
    );
  }, [words]);

  const groups = useMemo(
    () => [
      { id: "defects", label: "Defects", icon: AlertTriangle, items: defectResults },
      { id: "news", label: "News", icon: Megaphone, items: newsResults },
      ...(isMember ? [{ id: "wiki", label: "Knowledge Base", icon: BookOpen, items: wikiResults }] : []),
      { id: "evidence", label: "Evidence", icon: Camera, items: evidenceResults },
      { id: "members", label: "Members", icon: Users, items: memberResults },
      { id: "landmarks", label: "Places on campus", icon: MapPin, items: landmarkResults },
    ],
    [defectResults, newsResults, wikiResults, evidenceResults, memberResults, landmarkResults, isMember]
  );

  const total = groups.reduce((sum, group) => sum + group.items.length, 0);
  const activeGroup = urlFilters.type;
  const setActiveGroup = (value: string) => updateUrlFilters({ type: value });
  const visibleGroups = activeGroup === "all" ? groups : groups.filter((group) => group.id === activeGroup);
  const hasQuery = words.length > 0;

  return (
    <div className="mx-auto min-h-screen max-w-7xl px-4 py-14 sm:px-6 md:py-20">
      <Breadcrumbs className="mb-8" />

      <h1 className="page-title mb-3">Search IMAT</h1>
      <p className="mb-8 max-w-2xl text-text2">
        Search defects, news, the knowledge base, evidence and members — all in one place.
      </p>

      <div className="mb-6">
        <ExpandableSearch
          placeholder="Search defects, news, wiki, evidence, members..."
          value={query}
          onChange={setQuery}
          className="w-full"
        />
      </div>

      {!hasQuery && recentSearches.length > 0 && (
        <div className="mb-6">
          <div className="mb-2 flex items-center justify-between gap-3">
            <p className="text-xs font-mono uppercase tracking-[0.16em] text-text3">Recent searches</p>
            <button
              type="button"
              onClick={() => {
                try {
                  window.localStorage.removeItem(RECENT_SEARCHES_KEY);
                } catch {
                  // Ignore.
                }
                setRecentSearches([]);
              }}
              className="text-xs font-semibold text-text3 hover:text-textDefault"
            >
              Clear
            </button>
          </div>
          <div className="flex flex-wrap gap-2">
            {recentSearches.map((term) => (
              <button
                key={term}
                type="button"
                onClick={() => setQuery(term)}
                className="rounded-full border border-soft bg-bg px-3 py-1.5 text-sm text-text2 transition-colors hover:border-primary hover:text-primary"
              >
                {term}
              </button>
            ))}
          </div>
        </div>
      )}

      {!hasQuery && (
        <div className="rounded-xl border border-soft bg-bg px-4 py-8 text-center">
          <p className="text-sm font-semibold text-textDefault">What can you search for?</p>
          <p className="mx-auto mt-2 max-w-md text-sm text-text3">
            A defect ID like DEF-7A3762, a place like SAAT or Abiola Hall, a topic like convocation, a
            member&apos;s name, or any word from a report or article.
          </p>
          {!isMember && (
            <p className="mx-auto mt-3 max-w-md text-sm text-text3">
              <Link href="/login" className="font-semibold text-primary hover:underline">
                Sign in
              </Link>{" "}
              to also search the members&apos; knowledge base.
            </p>
          )}
        </div>
      )}

      {hasQuery && (
        <>
          <p className="mb-4 text-sm text-text3">
            {loading
              ? "Searching…"
              : total === 0
                ? `No results for “${debouncedQuery.trim()}”`
                : `${total} result${total === 1 ? "" : "s"} for “${debouncedQuery.trim()}”`}
          </p>

          {!loading && total > 0 && (
            <div className="mb-6">
              <FilterChips
                chips={[
                  { id: "all", label: "All", count: total },
                  ...groups.map((group) => ({ id: group.id, label: group.label, count: group.items.length })),
                ]}
                activeId={activeGroup}
                onChange={setActiveGroup}
                ariaLabel="Filter search results by type"
              />
            </div>
          )}

          {!loading && total === 0 && (
            <EmptyState
              icon={SearchX}
              title={`No results for “${debouncedQuery.trim()}”`}
              body="Try a different word — a defect ID, a place name, or a member's name. Check the spelling, or browse the issue tracker instead."
              action={
                <Link href="/issues" className="btn-outline btn-sm">
                  Browse the Issue Tracker
                </Link>
              }
            />
          )}

          {visibleGroups.map((group) => {
            // The member list is public (name and role only) — say so
            // explicitly when a search matches nothing in members, instead
            // of leaving the group silently absent as if it were hidden.
            if (group.id === "members" && group.items.length === 0 && hasQuery && !loading && total > 0) {
              return (
                <section key={group.id} className="mb-8">
                  <div className="mb-3 flex items-center gap-2">
                    <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-soft bg-bg2 text-primary">
                      <Users size={16} />
                    </span>
                    <h2 className="text-base font-bold text-textDefault">Members</h2>
                  </div>
                  <p className="rounded-xl border border-soft bg-bg px-4 py-3 text-sm text-text3">
                    No members matched &ldquo;{debouncedQuery.trim()}&rdquo;. The member list is public —
                    name and role only —{" "}
                    <Link href="/members" className="font-semibold text-primary hover:underline">
                      browse all members
                    </Link>
                    .
                  </p>
                </section>
              );
            }
            if (group.items.length === 0) return null;
            const Icon = group.icon;
            const limit = groupLimits[group.id] ?? GROUP_LIMIT;
            const shownItems = group.items.slice(0, limit);
            return (
              <section key={group.id} className="mb-8">
                <div className="mb-3 flex items-center gap-2">
                  <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-soft bg-bg2 text-primary">
                    <Icon size={16} />
                  </span>
                  <h2 className="text-base font-bold text-textDefault">{group.label}</h2>
                  <span className="rounded-full bg-bg3 px-2 py-0.5 font-mono text-[11px] font-bold text-text3">
                    {group.items.length}
                  </span>
                </div>

                <ul className="divide-y divide-soft overflow-hidden rounded-xl border border-soft bg-bg">
                  {shownItems.map((item) => {
                    if (group.id === "defects") {
                      const defect = item as DefectRow;
                      return (
                        <li key={defect.id}>
                          <Link href={`/issues/${defect.id}`} className="block px-4 py-3 transition-colors hover:bg-bg2">
                            <span className="flex flex-wrap items-center gap-2">
                              <span className="font-mono text-xs font-bold text-text3">{defect.id}</span>
                              <DefectStatusBadge status={defect.status} />
                            </span>
                            <span className="mt-1 block text-sm font-semibold text-textDefault">{defect.title}</span>
                            <span className="mt-1 block text-sm text-text3">
                              {snippet(defect.description, words, defect.category)}
                            </span>
                            <span className="mt-1 block text-xs text-text3">
                              {defect.campus_zones?.name ?? "Campus-wide"} · {STATUS_LABEL[defect.status] ?? defect.status}
                              {formatDate(defect.created_at) ? ` · ${formatDate(defect.created_at)}` : ""}
                            </span>
                          </Link>
                        </li>
                      );
                    }
                    if (group.id === "news") {
                      const article = item as NewsRow;
                      return (
                        <li key={article.id}>
                          <Link href={getAnnouncementHref(article.slug ?? article.id)} className="block px-4 py-3 transition-colors hover:bg-bg2">
                            <span className="flex flex-wrap items-center gap-2">
                              <span className="text-sm font-semibold text-textDefault">{article.title}</span>
                              {article.visibility === "members_only" && (
                                <span className="rounded-full border border-primary/40 bg-primary/10 px-2 py-0.5 text-[11px] font-bold text-primary">
                                  Members only
                                </span>
                              )}
                            </span>
                            <span className="mt-1 block text-sm text-text3">
                              {snippet(article.body, words, article.excerpt ?? article.topic ?? "")}
                            </span>
                            <span className="mt-1 block text-xs text-text3">
                              {article.topic ?? "News"}
                              {formatDate(article.published_at) ? ` · ${formatDate(article.published_at)}` : ""}
                            </span>
                          </Link>
                        </li>
                      );
                    }
                    if (group.id === "wiki") {
                      const page = item as WikiRow;
                      return (
                        <li key={page.id}>
                          <Link href={`/dashboard/wiki/${page.slug}`} className="block px-4 py-3 transition-colors hover:bg-bg2">
                            <span className="flex flex-wrap items-center gap-2">
                              <span className="text-sm font-semibold text-textDefault">{page.title}</span>
                              {page.status !== "published" && (
                                <span className="rounded-full border border-warning/40 bg-warning/10 px-2 py-0.5 text-[11px] font-bold text-warning">
                                  {page.status === "pending_approval" ? "Pending review" : "Draft"}
                                </span>
                              )}
                            </span>
                            <span className="mt-1 block text-sm text-text3">
                              {snippet(markdownToPlainText(page.content_markdown ?? ""), words, page.category)}
                            </span>
                            <span className="mt-1 block text-xs text-text3">
                              {page.category}
                              {page.author?.full_name ? ` · ${page.author.full_name}` : ""}
                              {formatDate(page.updated_at) ? ` · ${formatDate(page.updated_at)}` : ""}
                            </span>
                          </Link>
                        </li>
                      );
                    }
                    if (group.id === "evidence") {
                      const record = item as EvidenceRow;
                      return (
                        <li key={record.id}>
                          <Link href={`/evidence#evidence-${record.id}`} className="block px-4 py-3 transition-colors hover:bg-bg2">
                            <span className="text-sm font-semibold text-textDefault">{record.title}</span>
                            <span className="mt-1 block text-sm text-text3">
                              {snippet(record.description, words, record.category)}
                            </span>
                            <span className="mt-1 block text-xs text-text3">
                              {record.category}
                              {record.defect_id && defectTitles[record.defect_id]
                                ? ` · Linked to ${record.defect_id} — ${defectTitles[record.defect_id]}`
                                : ""}
                            </span>
                          </Link>
                        </li>
                      );
                    }
                    if (group.id === "landmarks") {
                      const landmark = item as (typeof CAMPUS_LANDMARKS)[number];
                      return (
                        <li key={landmark.id}>
                          <Link href={`/map?place=${landmark.id}`} className="block px-4 py-3 transition-colors hover:bg-bg2">
                            <span className="flex flex-wrap items-center gap-2">
                              <span className="text-sm font-semibold text-textDefault">{landmark.name}</span>
                              <span className="rounded-full border border-soft bg-bg2 px-2 py-0.5 text-[11px] font-bold text-text3">
                                {landmark.kind}
                              </span>
                            </span>
                            <span className="mt-1 block text-sm text-text3">{landmark.blurb}</span>
                            <span className="mt-1 block text-xs text-text3">{landmark.zone} · View on the campus map →</span>
                          </Link>
                        </li>
                      );
                    }
                    const member = item as MemberRow;
                    return (
                      <li key={member.id}>
                        <Link href={`/members?q=${encodeURIComponent(member.full_name)}`} className="block px-4 py-3 transition-colors hover:bg-bg2">
                          <span className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-semibold text-textDefault">{member.full_name}</span>
                            <RoleBadge role={member.role} />
                          </span>
                          <span className="mt-1 block text-xs text-text3">
                            {member.level ? `${member.level}00 Level · ` : ""}IMAT member
                          </span>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
                {group.items.length > limit ? (
                  <button
                    type="button"
                    onClick={() =>
                      setGroupLimits((current) => ({
                        ...current,
                        [group.id]: limit + GROUP_STEP,
                      }))
                    }
                    className="mt-2 text-sm font-semibold text-primary hover:underline"
                  >
                    Show more {group.label.toLowerCase()} ({group.items.length - limit} remaining)
                  </button>
                ) : group.items.length > GROUP_LIMIT ? (
                  <p className="mt-2 text-xs text-text3">
                    Showing all {group.items.length} {group.label.toLowerCase()} results.
                  </p>
                ) : null}
              </section>
            );
          })}
        </>
      )}
    </div>
  );
}
