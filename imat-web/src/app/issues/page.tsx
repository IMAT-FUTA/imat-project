"use client";

import { Suspense, useEffect, useMemo, useState } from "react";
import { BarChart2, ImageOff, MapPin, Plus, SearchX } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createSupabaseClient } from "@/lib/supabase/client";
import { formatDistanceToNow } from "date-fns";
import { ExpandableSearch } from "@/components/ExpandableSearch";
import FilterChips from "@/components/list/FilterChips";
import DefectStatusBadge from "@/components/defects/DefectStatusBadge";
import { publicStatusGroup } from "@/lib/defects";
import NewBadge from "@/components/lastVisit/NewBadge";
import EmptyState from "@/components/ui/EmptyState";
import { markdownToPlainText } from "@/lib/markdown";
import { Breadcrumbs } from "@/components/layout/Breadcrumbs";
import { useListUrlState } from "@/lib/useListUrlState";
import { readTrackedReport } from "@/lib/trackedReport";
import NotificationsHistoryPanel from "@/app/newsroom/NotificationsHistoryPanel";
import { motion } from "framer-motion";
import { PublicListSkeleton, SkListRows } from "@/components/ui/skeleton";
import { sectionReveal } from "@/lib/animations";

type Defect = {
  id: string;
  title: string;
  description: string | null;
  category: string;
  status: string;
  created_at: string;
  updated_at: string | null;
  photos: string[] | null;
  campus_zone_id: string | null;
  campus_zones: { name: string } | null;
};

export default function IssuesTrackerPage() {
  return (
    <Suspense fallback={<PublicListSkeleton variant="rows" />}>
      <IssuesTrackerContent />
    </Suspense>
  );
}

function IssuesTrackerContent() {
  const router = useRouter();
  const [defects, setDefects] = useState<Defect[]>([]);
  const [loading, setLoading] = useState(true);
  // Search + status + category + zone + sort live in the URL
  // (?q=&status=&category=&zone=&sort=) so Back, refresh, and a shared
  // link restore the list.
  const [urlFilters, updateUrlFilters, resetUrlFilters] = useListUrlState(
    { q: "", status: "all", category: "all", zone: "all", sort: "newest" },
    {
      allowed: {
        status: ["all", "reported", "under_assessment", "escalated", "acknowledged_by_works", "resolved"],
        category: ["all", "drainage", "road", "walkway", "structure", "other"],
        sort: ["newest", "updated"],
      },
    },
  );
  const search = urlFilters.q;
  const setSearch = (value: string) => updateUrlFilters({ q: value });
  const activeStatus = urlFilters.status;
  const setActiveStatus = (value: string) => updateUrlFilters({ status: value });
  const filterCategory = urlFilters.category;
  const setFilterCategory = (value: string) => updateUrlFilters({ category: value });
  const filterZone = urlFilters.zone;
  const setFilterZone = (value: string) => updateUrlFilters({ zone: value });
  const sort = urlFilters.sort;
  const setSort = (value: string) => updateUrlFilters({ sort: value });
  const [zones, setZones] = useState<Array<{ id: string; name: string }>>([]);
  // "Track your report" — a visitor types the DEF id from their
  // confirmation and jumps straight to that issue. No sign-in needed.
  const [trackId, setTrackId] = useState("");
  // The ID remembered after the visitor's own /report submission
  // (retention audit TOP 5 #4) — prefills the box and offers a one-tap
  // "Track DEF-X again" chip.
  const [storedTrackId, setStoredTrackId] = useState<string | null>(null);

  useEffect(() => {
    const stored = readTrackedReport();
    if (stored) {
      setStoredTrackId(stored.id);
      setTrackId(stored.id);
    }
  }, []);

  const submitTrackLookup = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const id = trackId.trim().toUpperCase();
    if (!id) return;
    router.push(`/issues/${encodeURIComponent(id)}`);
  };

  useEffect(() => {
    const fetchDefects = async () => {
      const supabase = createSupabaseClient();
      const { data, error } = await supabase
        .from("defects")
        .select(`
          id,
          title,
          description,
          category,
          status,
          created_at,
          updated_at,
          photos,
          campus_zone_id,
          campus_zones(name)
        `)
        .order("created_at", { ascending: false });

      if (data && !error) {
        setDefects(data as unknown as Defect[]);
      }
      const { data: zoneRows } = await supabase.from("campus_zones").select("id, name").order("name");
      setZones((zoneRows ?? []) as Array<{ id: string; name: string }>);
      setLoading(false);
    };

    fetchDefects();
  }, []);

  const getStatusBadge = (status: string) => <DefectStatusBadge status={status} />;

  const searchedDefects = useMemo(
    () =>
      defects.filter((d) => {
        const q = search.toLowerCase();
        return (
          d.title.toLowerCase().includes(q) ||
          d.id.toLowerCase().includes(q) ||
          d.category.toLowerCase().includes(q) ||
          (d.campus_zones?.name ?? "").toLowerCase().includes(q) ||
          (d.description ?? "").toLowerCase().includes(q)
        );
      }),
    [defects, search],
  );

  const statusCounts = useMemo(() => {
    const counts: Record<string, number> = {
      all: searchedDefects.length,
      reported: 0,
      under_assessment: 0,
      escalated: 0,
      acknowledged_by_works: 0,
      resolved: 0,
    };
    for (const d of searchedDefects) {
      const group = publicStatusGroup(d.status);
      if (counts[group] !== undefined) counts[group] += 1;
    }
    return counts;
  }, [searchedDefects]);

  const filteredDefects = useMemo(
    () =>
      searchedDefects
        .filter((d) => {
          if (activeStatus !== "all" && publicStatusGroup(d.status) !== activeStatus) return false;
          if (filterCategory !== "all" && d.category !== filterCategory) return false;
          if (filterZone !== "all" && d.campus_zone_id !== filterZone) return false;
          return true;
        })
        // "Recently updated" surfaces what's moving instead of only
        // what's newest — updated_at falls back to created_at.
        .sort((a, b) => {
          const aKey = sort === "updated" ? (a.updated_at ?? a.created_at) : a.created_at;
          const bKey = sort === "updated" ? (b.updated_at ?? b.created_at) : b.created_at;
          return +new Date(bKey) - +new Date(aKey);
        }),
    [searchedDefects, activeStatus, filterCategory, filterZone, sort],
  );

  return (
    <div className="mx-auto flex min-h-screen max-w-6xl flex-col px-4 py-12 sm:px-6 sm:py-16">
      {/* The newsroom History button lives here too, so a visitor on the
          tracker can see what's new or unread without going to /newsroom. */}
      <NotificationsHistoryPanel />
      <Breadcrumbs className="mb-8" />

      <motion.div
        variants={sectionReveal}
        initial="hidden"
        whileInView="visible"
        viewport={{ once: true }}
      >
        <div className="hero-panel mb-8 p-5 sm:p-7">
          <div className="mb-4 inline-flex items-center gap-2 rounded border border-accent/40 bg-accent/10 px-3 py-1 font-mono text-xs font-black uppercase tracking-[0.16em] text-accent">
            Live Defect Registry
          </div>
          <h1 className="mb-4 text-3xl font-black text-textDefault md:text-5xl">Public Issue Tracker</h1>
          <p className="max-w-2xl text-sm leading-relaxed text-text2 sm:text-base">
            Live tracking of all reported infrastructural issues on campus. To protect student privacy and field operations, internal severity metrics and officer assignments are hidden.
          </p>
        </div>

        <form
          onSubmit={submitTrackLookup}
          className="mb-8 flex flex-col gap-3 rounded-lg border border-soft bg-bg2 p-4 sm:flex-row sm:items-end"
        >
          <div className="min-w-0 flex-1">
            <label htmlFor="track-report-id" className="mb-1.5 block text-xs font-bold uppercase tracking-wider text-text2">
              Track your report
            </label>
            <input
              id="track-report-id"
              type="text"
              value={trackId}
              onChange={(e) => setTrackId(e.target.value)}
              placeholder="Enter your report ID, e.g. DEF-ABC123"
              className="w-full rounded-lg border border-soft bg-bg px-3 py-2 font-mono text-sm text-textDefault placeholder:text-text3 focus:border-primary focus:outline-none"
            />
          </div>
          <button
            type="submit"
            className="shrink-0 rounded-lg bg-primary px-4 py-2 text-sm font-bold text-white transition-colors hover:bg-primary/85 disabled:cursor-not-allowed disabled:opacity-50"
            disabled={!trackId.trim()}
          >
            Track report
          </button>
          <p className="text-xs text-text3 sm:self-center">
            No sign-in needed — the ID is on your confirmation after reporting.
          </p>
        </form>

        {storedTrackId && trackId.trim().toUpperCase() !== storedTrackId && (
          <div className="-mt-5 mb-8">
            <button
              type="button"
              onClick={() => router.push(`/issues/${encodeURIComponent(storedTrackId)}`)}
              className="text-sm font-semibold text-primary hover:underline"
            >
              Track {storedTrackId} again →
            </button>
          </div>
        )}

        <div className="mb-8 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="sm:max-w-[34rem]">
            <FilterChips
              chips={[
                { id: "all", label: "All", count: statusCounts.all },
                { id: "reported", label: "Reported", count: statusCounts.reported },
                { id: "under_assessment", label: "Under Assessment", count: statusCounts.under_assessment },
                { id: "escalated", label: "Escalated", count: statusCounts.escalated },
                { id: "acknowledged_by_works", label: "Works Notified", count: statusCounts.acknowledged_by_works },
                { id: "resolved", label: "Resolved", count: statusCounts.resolved },
              ]}
              activeId={activeStatus}
              onChange={setActiveStatus}
              ariaLabel="Filter issues by status"
            />
          </div>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <ExpandableSearch
              placeholder="Search title, ID, zone, category…"
              value={search}
              onChange={setSearch}
              className="w-full sm:w-[22rem]"
            />
            <Link href="/map" className="btn-outline btn-sm shrink-0">
              <MapPin size={15} /> View map
            </Link>
            <Link href="/portal/analytics" className="btn-outline btn-sm shrink-0">
              <BarChart2 size={15} /> Campus analytics
            </Link>
            <Link href="/report" className="btn-accent btn-sm shrink-0">
              <Plus size={15} /> Report an issue
            </Link>
          </div>
        </div>

        <div className="mb-8 flex flex-col gap-3 sm:flex-row">
          <select
            value={sort}
            onChange={(e) => setSort(e.target.value)}
            aria-label="Sort issues"
            className="rounded-lg border border-soft bg-surfaceStrong px-4 py-2 text-sm text-textDefault focus:border-primary focus:outline-none"
          >
            <option value="newest">Newest first</option>
            <option value="updated">Recently updated</option>
          </select>
          <select
            value={filterCategory}
            onChange={(e) => setFilterCategory(e.target.value)}
            aria-label="Filter by category"
            className="rounded-lg border border-soft bg-surfaceStrong px-4 py-2 text-sm text-textDefault focus:border-primary focus:outline-none"
          >
            <option value="all">All categories</option>
            <option value="drainage">Drainage</option>
            <option value="road">Roads</option>
            <option value="walkway">Walkways</option>
            <option value="structure">Structures</option>
            <option value="other">Other</option>
          </select>
          <select
            value={filterZone}
            onChange={(e) => setFilterZone(e.target.value)}
            aria-label="Filter by campus zone"
            className="rounded-lg border border-soft bg-surfaceStrong px-4 py-2 text-sm text-textDefault focus:border-primary focus:outline-none"
          >
            <option value="all">All zones</option>
            {zones.map((z) => (
              <option key={z.id} value={z.id}>{z.name}</option>
            ))}
          </select>
          {(filterCategory !== "all" || filterZone !== "all" || sort !== "newest") && (
            <button
              type="button"
              onClick={() => updateUrlFilters({ category: "all", zone: "all", sort: "newest" })}
              className="text-left text-sm font-semibold text-primary hover:underline sm:self-center"
            >
              Clear filters
            </button>
          )}
        </div>
      </motion.div>

      <motion.div
        variants={sectionReveal}
        initial="hidden"
        whileInView="visible"
        viewport={{ once: true }}
      >
        {/* Desktop: table. Phones: stacked cards with a photo thumbnail —
            tapping a card opens the public defect detail view. */}
        {loading ? (
          <SkListRows count={6} withImage />
        ) : filteredDefects.length === 0 ? (
          <EmptyState
            icon={SearchX}
            title="No issues match"
            body={search || activeStatus !== "all" ? "Try a different search or status filter." : "No issues have been reported yet."}
            action={
              (search || activeStatus !== "all" || filterCategory !== "all" || filterZone !== "all") ? (
                <button
                  type="button"
                  onClick={() => resetUrlFilters()}
                  className="text-sm font-semibold text-primary hover:underline"
                >
                  Clear filters
                </button>
              ) : undefined
            }
          />
        ) : (
          <>
            <div className="ticket-card hidden overflow-x-auto rounded-lg md:block">
              <table className="w-full text-left border-collapse min-w-[700px]">
                <thead>
                  <tr className="border-b border-borderDark bg-bg font-mono text-xs uppercase tracking-wider text-text3">
                    <th className="p-4 font-medium">Issue ID / Title</th>
                    <th className="p-4 font-medium">Location Zone</th>
                    <th className="p-4 font-medium">Category</th>
                    <th className="p-4 font-medium">Date Reported</th>
                    <th className="p-4 font-medium text-right">Current Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-borderDark/50 text-sm text-textDefault">
                  {filteredDefects.map((defect) => (
                    <tr key={defect.id} className="hover:bg-bg/50 transition-colors">
                      <td className="p-4">
                        <Link href={`/issues/${defect.id}`} className="flex items-start gap-3">
                          {defect.photos?.[0] ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={defect.photos[0]} alt={`${defect.title} — photo`} className="h-12 w-12 shrink-0 rounded-lg border border-soft object-cover" />
                          ) : (
                            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg border border-soft bg-bg3 text-text3">
                              <ImageOff size={16} />
                            </span>
                          )}
                          <span>
                            <span className="mb-1 flex flex-wrap items-center gap-2 font-mono text-xs text-text3">
                              {defect.id}
                              <NewBadge createdAt={defect.created_at} />
                            </span>
                            <span className="block max-w-sm font-medium text-textDefault hover:text-primary hover:underline">{defect.title}</span>
                            {defect.description && (
                              <span className="mt-1 block max-w-sm truncate text-xs text-text2">
                                {markdownToPlainText(defect.description).slice(0, 120)}
                              </span>
                            )}
                          </span>
                        </Link>
                      </td>
                      <td className="p-4 text-text2">
                        {defect.campus_zones?.name || <span className="text-text3 italic">Unspecified</span>}
                      </td>
                      <td className="p-4">
                        <span className="px-2 py-1 uppercase tracking-wider text-[10px] font-bold bg-bg3 text-text2 rounded border border-borderDark">
                          {defect.category}
                        </span>
                      </td>
                      <td className="p-4 text-text2 font-mono text-xs" title={formatDistanceToNow(new Date(defect.created_at), { addSuffix: true })}>
                        {new Date(defect.created_at).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" })}
                      </td>
                      <td className="p-4 text-right">
                        {getStatusBadge(defect.status)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="space-y-4 md:hidden">
              {filteredDefects.map((defect) => {
            const firstPhoto = defect.photos?.[0];
            return (
              <Link
                key={defect.id}
                href={`/issues/${defect.id}`}
                className="ticket-card block overflow-hidden rounded-lg transition-colors hover:border-primary/50"
              >
                {firstPhoto ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={firstPhoto} alt={`${defect.title} — photo`} className="h-40 w-full object-cover" />
                ) : (
                  <div className="flex h-40 w-full items-center justify-center gap-2 bg-bg3 text-text3">
                    <ImageOff size={18} />
                    <span className="text-xs font-mono uppercase tracking-wider">No photo</span>
                  </div>
                )}
                <div className="p-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <h2 className="min-w-0 flex-1 text-base font-bold leading-snug text-textDefault">
                      {defect.title}
                    </h2>
                    <span className="flex items-center gap-2">
                      <NewBadge createdAt={defect.created_at} />
                      {getStatusBadge(defect.status)}
                    </span>
                  </div>
                  <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 text-xs text-text2">
                    <div><dt className="font-mono uppercase tracking-wider text-text3">ID</dt><dd className="font-mono">{defect.id}</dd></div>
                    <div><dt className="font-mono uppercase tracking-wider text-text3">Zone</dt><dd>{defect.campus_zones?.name || "Unspecified zone"}</dd></div>
                    <div><dt className="font-mono uppercase tracking-wider text-text3">Category</dt><dd className="uppercase tracking-wider">{defect.category}</dd></div>
                    <div><dt className="font-mono uppercase tracking-wider text-text3">Reported</dt><dd>{new Date(defect.created_at).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" })}</dd></div>
                  </dl>
                </div>
              </Link>
            );
          })}
            </div>
          </>
        )}
      </motion.div>
    </div>
  );
}
