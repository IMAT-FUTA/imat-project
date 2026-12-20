"use client";

import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { createSupabaseClient } from "@/lib/supabase/client";
import { Map as MapIcon, Filter, AlertTriangle, FileText, Plus, Trash2 } from "lucide-react";
import { toast } from "react-hot-toast";
import { ExpandableSearch } from "@/components/ExpandableSearch";
import FilterChips from "@/components/list/FilterChips";
import MobileFilterPanel from "@/components/ui/MobileFilterPanel";
import ConfirmDialog from "@/components/ui/ConfirmDialog";
import { isAdminOrOwner } from "@/lib/access";
import Link from "next/link";
import { formatDistanceToNow } from "date-fns";
import { Breadcrumbs } from "@/components/layout/Breadcrumbs";
import { SEVERITY_LEVELS, severityBadgeClass, severityBadgeText, severityFilterLabel } from "@/lib/severity";
import { STATUS_LABEL,  boardCategory } from "@/lib/defects";
import { daysOverdue, isOverdue, type SlaCriteria } from "@/lib/sla";
import DirectionsButton from "@/components/directions/DirectionsButton";
import { useListUrlState } from "@/lib/useListUrlState";
import { DashboardListSkeleton, Sk, SkListRows } from "@/components/ui/skeleton";

type DefectRecord = {
  id: string;
  title: string;
  description: string;
  category: string;
  severity: number;
  status: string;
  created_at: string;
  location_lat: number | null;
  location_lng: number | null;
  campus_zone_id: string | null;
  reported_by: string | null;
  campus_zones: { name: string } | null;
  assignee: { full_name: string } | null; // Officer assigned
};

export default function InternalDefectsLogPage() {
  return (
    <Suspense fallback={<DashboardListSkeleton />}>
      <InternalDefectsLogContent />
    </Suspense>
  );
}

function InternalDefectsLogContent() {
  const [defects, setDefects] = useState<DefectRecord[]>([]);
  const [loading, setLoading] = useState(true);
  // Search + severity + status + category + zone + mine + overdue live in
  // the URL (?search=&severity=&minSeverity=&status=&category=&zone=&mine=1&overdue=1&reporter=)
  // so Back, refresh, and a shared link restore the list. This replaces the
  // old one-way mount reader (status/search/minSeverity/overdue only).
  // `reporter` is a deep link from the member directory ("defects reported
  // by X") — it is a filter, but it is NOT remembered across visits.
  const [urlFilters, updateUrlFilters, resetUrlFilters] = useListUrlState(
    { search: "", severity: "all", minSeverity: "", status: "all", category: "all", zone: "all", mine: "", overdue: "", reporter: "" },
    {
      allowed: {
        severity: ["all", "1", "2", "3", "4", "5"],
        minSeverity: ["1", "2", "3", "4", "5"],
        status: ["all", "reported", "assessed", "escalated", "acknowledged_by_works", "resolved"],
        category: ["all", "drainage", "road", "walkway", "structure", "other"],
        mine: ["1"],
        overdue: ["1"],
      },
    },
  );
  const search = urlFilters.search;
  const setSearch = (value: string) => updateUrlFilters({ search: value });
  const filterSeverity = urlFilters.severity;
  const setFilterSeverity = (value: string) => updateUrlFilters({ severity: value });
  const minSeverity = urlFilters.minSeverity ? Number(urlFilters.minSeverity) : null;
  const setMinSeverity = (value: number | null) =>
    updateUrlFilters({ minSeverity: value === null ? "" : String(value) });
  const activeStatus = urlFilters.status;
  const setActiveStatus = (value: string) => updateUrlFilters({ status: value });
  const filterCategory = urlFilters.category;
  const setFilterCategory = (value: string) => updateUrlFilters({ category: value });
  const filterZone = urlFilters.zone;
  const setFilterZone = (value: string) => updateUrlFilters({ zone: value });
  const mineOnly = urlFilters.mine === "1";
  const setMineOnly = (value: boolean | ((prev: boolean) => boolean)) =>
    updateUrlFilters({ mine: (typeof value === "function" ? value(mineOnly) : value) ? "1" : "" });
  const overdueOnly = urlFilters.overdue === "1";
  const setOverdueOnly = (value: boolean | ((prev: boolean) => boolean)) =>
    updateUrlFilters({ overdue: (typeof value === "function" ? value(overdueOnly) : value) ? "1" : "" });
  const reporterId = urlFilters.reporter;
  const [reporterName, setReporterName] = useState<string | null>(null);
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  // Owner/admin only: the delete button. The server re-checks the role.
  const [viewerRole, setViewerRole] = useState<string | null>(null);
  const [defectToDelete, setDefectToDelete] = useState<DefectRecord | null>(null);
  const [deletingDefect, setDeletingDefect] = useState(false);
  const [zones, setZones] = useState<Array<{ id: string; name: string }>>([]);
  const [criteria, setCriteria] = useState<SlaCriteria[]>([]);

  // Remember the member's last-used filters across visits (localStorage).
  // A bare visit (no filter keys in the URL at all) restores them once;
  // a shared/deep link with its own filters always wins. Clearing all
  // filters forgets the stored set too.
  const FILTER_KEYS = ["search", "severity", "minSeverity", "status", "category", "zone", "mine", "overdue"] as const;
  const hasActiveFilters =
    search !== "" ||
    filterSeverity !== "all" ||
    minSeverity !== null ||
    activeStatus !== "all" ||
    filterCategory !== "all" ||
    filterZone !== "all" ||
    mineOnly ||
    overdueOnly ||
    reporterId !== "";
  const restoredFiltersRef = useRef(false);
  // Active-filter count for the mobile Filters badge.
  const activeFilterCount =
    (search !== "" ? 1 : 0) +
    (filterSeverity !== "all" ? 1 : 0) +
    (minSeverity !== null ? 1 : 0) +
    (activeStatus !== "all" ? 1 : 0) +
    (filterCategory !== "all" ? 1 : 0) +
    (filterZone !== "all" ? 1 : 0) +
    (mineOnly ? 1 : 0) +
    (overdueOnly ? 1 : 0) +
    (reporterId !== "" ? 1 : 0);
  useEffect(() => {
    if (restoredFiltersRef.current) return;
    restoredFiltersRef.current = true;
    try {
      const params = new URLSearchParams(window.location.search);
      if (FILTER_KEYS.some((key) => params.get(key) !== null)) return;
      const raw = window.localStorage.getItem("imat_defects_last_filters");
      if (!raw) return;
      const saved = JSON.parse(raw) as Partial<Record<string, string>>;
      const patch: Record<string, string> = {};
      for (const key of FILTER_KEYS) {
        if (typeof saved[key] === "string" && saved[key] !== "") patch[key] = saved[key];
      }
      if (Object.keys(patch).length > 0) updateUrlFilters(patch as Partial<typeof urlFilters>);
    } catch {
      // Storage unavailable or a bad saved value — the list just opens unfiltered.
    }
    // Once on mount: the filter values are read from the closure.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    try {
      const isDefault =
        search === "" &&
        filterSeverity === "all" &&
        minSeverity === null &&
        activeStatus === "all" &&
        filterCategory === "all" &&
        filterZone === "all" &&
        !mineOnly &&
        !overdueOnly;
      if (isDefault) {
        window.localStorage.removeItem("imat_defects_last_filters");
      } else {
        window.localStorage.setItem(
          "imat_defects_last_filters",
          JSON.stringify({ search, severity: filterSeverity, minSeverity: minSeverity === null ? "" : String(minSeverity), status: activeStatus, category: filterCategory, zone: filterZone, mine: mineOnly ? "1" : "", overdue: overdueOnly ? "1" : "" }),
        );
      }
    } catch {
      // Never break the list over storage.
    }
  }, [search, filterSeverity, minSeverity, activeStatus, filterCategory, filterZone, mineOnly, overdueOnly]);

  // The directory links here with ?reporter=<member id> — show whose
  // defects these are, with a one-tap way back to the full list.
  useEffect(() => {
    if (!reporterId) {
      setReporterName(null);
      return;
    }
    let cancelled = false;
    const supabase = createSupabaseClient();
    supabase
      .from("users")
      .select("full_name")
      .eq("id", reporterId)
      .maybeSingle()
      .then(({ data }) => {
        if (!cancelled) setReporterName((data as { full_name: string | null } | null)?.full_name ?? null);
      });
    return () => {
      cancelled = true;
    };
  }, [reporterId]);

  useEffect(() => {
    const fetchInternalDefects = async () => {
      const supabase = createSupabaseClient();
      const { data: { session } } = await supabase.auth.getSession();
      setCurrentUserId(session?.user?.id ?? null);
      if (session?.user?.id) {
        const { data: profile } = await supabase
          .from("users")
          .select("role")
          .eq("id", session.user.id)
          .maybeSingle();
        setViewerRole((profile as { role: string | null } | null)?.role ?? null);
      }
      const { data, error } = await supabase
        .from("defects")
        .select(`
          id, 
          title, 
          description,
          category, 
          severity, 
          status, 
          created_at, 
          location_lat, 
          location_lng,
          campus_zone_id,
          reported_by,
          campus_zones(name),
          assignee:users!defects_assigned_to_fkey(full_name) 
        `)
        .order("created_at", { ascending: false });

      if (data && !error) {
        setDefects(data as unknown as DefectRecord[]);
      }
      const { data: zoneRows } = await supabase.from("campus_zones").select("id, name").order("name");
      setZones((zoneRows ?? []) as Array<{ id: string; name: string }>);
      // SLA targets for the overdue flags — same source the analytics page uses.
      const { data: criteriaRows } = await supabase
        .from("severity_criteria")
        .select("severity_level, target_resolution_days")
        .order("severity_level", { ascending: true });
      setCriteria((criteriaRows ?? []) as SlaCriteria[]);
      setLoading(false);
    };

    fetchInternalDefects();
  }, []);

  const STATUS_BADGE: Record<string, string> = {
    reported: "badge-warning",
    assessed: "badge-info",
    escalated: "badge-escalated",
    acknowledged_by_works: "badge-accent",
    resolved: "badge-success",
  };

  const getSeverityBadge = (level: number) => (
    <span className={severityBadgeClass(level)}>{severityBadgeText(level)}</span>
  );

  // The status chip on the filter row says "Works Notified" — the table
  // badge used to show the raw status "acknowledged by works" instead.
  // (STATUS_LABEL lives in lib/defects so the detail page uses the same words.)

  // Search first, then status — chip counts reflect the current search.
  // The severity dropdown still applies on top of both.
  const searchedDefects = useMemo(
    () =>
      defects.filter(
        (d) =>
          d.id.toLowerCase().includes(search.toLowerCase()) ||
          d.title.toLowerCase().includes(search.toLowerCase()) ||
          (d.description ?? "").toLowerCase().includes(search.toLowerCase()) ||
          d.campus_zones?.name.toLowerCase().includes(search.toLowerCase()),
      ),
    [defects, search],
  );

  const statusCounts = useMemo(() => {
    const counts: Record<string, number> = {
      all: searchedDefects.length,
      reported: 0,
      assessed: 0,
      escalated: 0,
      acknowledged_by_works: 0,
      resolved: 0,
    };
    for (const d of searchedDefects) {
      if (counts[d.status] !== undefined) counts[d.status] += 1;
    }
    return counts;
  }, [searchedDefects]);

  const filteredDefects = searchedDefects.filter((d) => {
    if (activeStatus !== "all" && d.status !== activeStatus) return false;
    if (minSeverity !== null && d.severity < minSeverity) return false;
    if (mineOnly && d.reported_by !== currentUserId) return false;
    if (reporterId && d.reported_by !== reporterId) return false;
    if (overdueOnly && !isOverdue(d, criteria)) return false;
    if (filterCategory !== "all" && d.category !== filterCategory) return false;
    if (filterZone !== "all" && d.campus_zone_id !== filterZone) return false;
    if (filterSeverity === "all") return true;
    return d.severity === parseInt(filterSeverity);
  });

  const overdueCount = useMemo(
    () => searchedDefects.filter((d) => isOverdue(d, criteria)).length,
    [searchedDefects, criteria]
  );

  // Owner/admin delete: the route re-checks the role server-side and
  // hard-deletes the defect (comments, history, follows and assessments
  // cascade; evidence unlinks). The row drops out of this list at once.
  const deleteDefect = async (defect: DefectRecord) => {
    setDeletingDefect(true);
    try {
      const res = await fetch(`/api/defects/${encodeURIComponent(defect.id)}`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      const json = (await res.json().catch(() => null)) as { error?: string } | null;
      if (!res.ok) {
        toast.error(json?.error ?? "Failed to delete the defect.");
        return;
      }
      setDefects((prev) => prev.filter((d) => d.id !== defect.id));
      setDefectToDelete(null);
      toast.success("Defect deleted.");
    } catch {
      toast.error("Failed to delete the defect.");
    } finally {
      setDeletingDefect(false);
    }
  };

   return (
     <div className="mx-auto w-full px-4 py-4 animate-in fade-in duration-500 sm:px-6 sm:py-6">
       
       <Breadcrumbs className="mb-3 sm:mb-8" />
       
       <div className="mb-3 sm:mb-8 flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl md:text-3xl font-bold text-textDefault mb-2 flex items-center gap-2">
             <AlertTriangle className="text-warning"/> Defect Masterlist (Internal)
          </h1>
          <p className="hidden text-text2 sm:block">
            Secure administrative view. Contains sensitive engineering metrics, officer assignments, and direct GPS vectors.
          </p>
        </div>
        
        <Link href="/dashboard/defects/new" aria-label="New field assessment" title="New field assessment" className="bg-warning hover:brightness-110 text-black font-bold px-4 py-2 rounded-lg transition-colors flex items-center gap-2 text-sm">
          <Plus size={16} /> <span className="hidden sm:inline">New Field Assessment</span>
        </Link>
      </div>

         <div className="glass-panel mb-6 flex flex-col gap-4 rounded-xl p-4 md:flex-row">
            <div className="flex-grow flex items-center gap-3 rounded-lg border border-soft bg-surfaceStrong px-4 py-2">
            <ExpandableSearch placeholder="Search defect IDs, titles, descriptions, or zones..." value={search} onChange={setSearch} className="w-full" />
            </div>
            <div className="flex min-w-[200px] items-center gap-3 rounded-lg border border-soft bg-surfaceStrong px-4 py-2">
               <Filter size={18} className="text-text3" />
               <select 
                 value={filterSeverity} 
                 onChange={e => setFilterSeverity(e.target.value)}
                 className="w-full bg-transparent border-none focus:outline-none text-textDefault text-sm font-mono appearance-none"
               >
                 <option value="all">All Severities</option>
                 {SEVERITY_LEVELS.map((sev) => (
                   <option key={sev.level} value={sev.level}>
                     {severityFilterLabel(sev.level)}
                   </option>
                 ))}
               </select>
            </div>
         </div>

         <MobileFilterPanel
           badge={activeFilterCount}
           summary={
             <span className="text-xs font-normal text-text3">
               {filteredDefects.length} shown
             </span>
           }
         >
         <div className="glass-panel mb-6 flex flex-col gap-4 rounded-xl p-4 md:flex-row md:items-center">
            <div className="flex min-w-[180px] flex-1 items-center gap-3 rounded-lg border border-soft bg-surfaceStrong px-4 py-2">
               <Filter size={18} className="text-text3" />
               <select
                 value={filterCategory}
                 onChange={e => setFilterCategory(e.target.value)}
                 aria-label="Filter by category"
                 className="w-full bg-transparent border-none focus:outline-none text-textDefault text-sm font-mono appearance-none"
               >
                 <option value="all">All Categories</option>
                 <option value="drainage">Drainage</option>
                 <option value="road">Roads</option>
                 <option value="walkway">Walkways</option>
                 <option value="structure">Structures</option>
                 <option value="other">Other</option>
               </select>
            </div>
            <div className="flex min-w-[180px] flex-1 items-center gap-3 rounded-lg border border-soft bg-surfaceStrong px-4 py-2">
               <Filter size={18} className="text-text3" />
               <select
                 value={filterZone}
                 onChange={e => setFilterZone(e.target.value)}
                 aria-label="Filter by campus zone"
                 className="w-full bg-transparent border-none focus:outline-none text-textDefault text-sm font-mono appearance-none"
               >
                 <option value="all">All Zones</option>
                 {zones.map((z) => (
                   <option key={z.id} value={z.id}>{z.name}</option>
                 ))}
               </select>
            </div>
            <button
              type="button"
              onClick={() => setMineOnly((v) => !v)}
              aria-pressed={mineOnly}
              className={`shrink-0 rounded-lg border px-4 py-2 text-sm font-bold transition-colors ${mineOnly ? "border-primary bg-primary/10 text-primary" : "border-soft bg-surfaceStrong text-textDefault hover:border-primary"}`}
            >
              My defects only
            </button>
            <button
              type="button"
              onClick={() => setOverdueOnly((v) => !v)}
              aria-pressed={overdueOnly}
              title="Show only defects past their SLA target date"
              className={`shrink-0 rounded-lg border px-4 py-2 text-sm font-bold transition-colors ${overdueOnly ? "border-danger bg-danger/10 text-danger" : "border-soft bg-surfaceStrong text-textDefault hover:border-danger"}`}
            >
              Overdue only{overdueCount > 0 ? ` (${overdueCount})` : ""}
            </button>
         </div>

         {minSeverity !== null && (
           <div className="mb-4 flex items-center gap-2 text-sm">
             <span className="rounded-full border border-danger/30 bg-danger/10 px-3 py-1 text-xs font-semibold text-danger">
               Severity {minSeverity} and above
             </span>
             <button type="button" onClick={() => setMinSeverity(null)} className="text-xs font-semibold text-primary hover:underline">
               Clear
             </button>
           </div>
         )}

         {overdueOnly && (
           <div className="mb-4 flex items-center gap-2 text-sm">
             <span className="rounded-full border border-danger/30 bg-danger/10 px-3 py-1 text-xs font-semibold text-danger">
               Overdue only — {overdueCount} defect{overdueCount === 1 ? "" : "s"} past SLA
             </span>
             <button type="button" onClick={() => setOverdueOnly(false)} className="text-xs font-semibold text-primary hover:underline">
               Clear
             </button>
           </div>
         )}

         {reporterId && (
           <div className="mb-4 flex items-center gap-2 text-sm">
             <span className="rounded-full border border-primary/30 bg-primary/10 px-3 py-1 text-xs font-semibold text-primary">
               Reported by {reporterName ?? "this member"}
             </span>
             <button type="button" onClick={() => updateUrlFilters({ reporter: "" })} className="text-xs font-semibold text-primary hover:underline">
               Clear
             </button>
           </div>
         )}

         {hasActiveFilters && (
           <div className="mb-4">
             <button
               type="button"
               onClick={() => {
                 resetUrlFilters();
                 try {
                   window.localStorage.removeItem("imat_defects_last_filters");
                 } catch {
                   // ignore
                 }
               }}
               className="rounded-lg border border-soft bg-bg px-3 py-1.5 text-xs font-semibold text-text2 transition-colors hover:border-primary hover:text-primary"
             >
               Clear all filters
             </button>
           </div>
         )}

         <div className="mb-6">
           <FilterChips
             chips={[
               { id: "all", label: "All", count: statusCounts.all },
               { id: "reported", label: "Reported", count: statusCounts.reported },
               { id: "assessed", label: "Assessed", count: statusCounts.assessed },
               { id: "escalated", label: "Escalated", count: statusCounts.escalated },
               { id: "acknowledged_by_works", label: "Works Notified", count: statusCounts.acknowledged_by_works },
               { id: "resolved", label: "Resolved", count: statusCounts.resolved },
             ]}
             activeId={activeStatus}
             onChange={setActiveStatus}
             ariaLabel="Filter defects by status"
           />
         </div>
         </MobileFilterPanel>

      {/* Desktop: table. Phones: stacked cards (same pattern as the
          applications page), with the full action as a wide button. */}
      <div className="glass-panel hidden overflow-x-auto rounded-xl md:block">
        <table className="w-full text-left border-collapse min-w-[680px]">
          <thead>
            <tr className="bg-bg border-b border-soft font-mono text-[10px] uppercase text-text3 tracking-wider">
              <th className="p-3 font-medium">Tracking ID / Title</th>
              <th className="p-3 font-medium">Category</th>
              <th className="p-3 font-medium">Recorded Severity</th>
              <th className="p-3 font-medium">FUTA Zone</th>
              <th className="p-3 font-medium">Field Officer</th>
              <th className="p-3 font-medium">GPS Vector</th>
              <th className="p-3 font-medium">Status</th>
              <th className="p-3 font-medium text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-borderDark/50 text-sm text-textDefault">
            {loading ? (
              <tr>
                <td colSpan={8} className="p-3">
                  <div className="space-y-3" aria-hidden="true">
                    {Array.from({ length: 5 }).map((_, i) => (
                      <Sk key={i} className="h-10 w-full" />
                    ))}
                  </div>
                </td>
              </tr>
            ) : filteredDefects.length === 0 ? (
              <tr>
                <td colSpan={8} className="p-12 text-center bg-bg/50">
                  <p className="font-semibold text-textDefault">No defects match these filters.</p>
                  <p className="mt-1 text-sm text-text3">Try a different search or status, or record a new defect.</p>
                  <Link href="/dashboard/defects/new" className="mt-4 inline-block rounded-lg border border-primary bg-primary/10 px-4 py-2 text-sm font-semibold text-primary hover:bg-primary/15">
                    Record a defect
                  </Link>
                </td>
              </tr>
            ) : (
              filteredDefects.map(defect => (
                <tr key={defect.id} className="hover:bg-bg/50 transition-colors">
                  <td className="p-3">
                    <div className="font-mono text-xs text-text3 mb-1">{defect.id}</div>
                    <div className="font-medium max-w-[200px] truncate" title={defect.title}>{defect.title}</div>
                    <div className="text-[10px] text-text3 mt-1 uppercase" title={new Date(defect.created_at).toLocaleString()}>
                      {formatDistanceToNow(new Date(defect.created_at))} ago
                    </div>
                  </td>
                  <td className="p-3 text-text2">{boardCategory(defect.category) ?? "General"}</td>
                  <td className="p-3">
                    {getSeverityBadge(defect.severity)}
                  </td>
                  <td className="p-3 text-text2 max-w-[140px] truncate" title={defect.campus_zones?.name || "Unmapped"}>
                    {defect.campus_zones?.name || "Unmapped"}
                  </td>
                  <td className="p-3 text-text2">
                    {defect.assignee?.full_name ? (
                      <span className="block max-w-[120px] truncate" title={defect.assignee.full_name}>
                        {defect.assignee.full_name}
                      </span>
                    ) : (
                      <span className="text-text3 italic text-xs">Unassigned</span>
                    )}
                  </td>
                  <td className="p-3">
                    {defect.location_lat && defect.location_lng ? (
                       <DirectionsButton
                         lat={defect.location_lat}
                         lng={defect.location_lng}
                         label={defect.title}
                         className="inline-flex items-center gap-1.5 text-primary hover:text-primary font-mono text-xs hover:underline"
                       >
                         <MapIcon size={12}/> Directions
                       </DirectionsButton>
                    ) : (
                       <span className="text-text3 font-mono text-xs" title="Location not recorded">Not recorded</span>
                    )}
                  </td>
                  <td className="p-3">
                    <div className="flex flex-wrap items-center gap-1">
                      <span className={`badge ${STATUS_BADGE[defect.status] ?? "badge-neutral"}`}>
                        {STATUS_LABEL[defect.status] ?? defect.status.replace(/_/g, " ")}
                      </span>
                      {isOverdue(defect, criteria) && (
                        <span
                          className="badge badge-danger"
                          title={`Past the SLA target by ${daysOverdue(defect, criteria)} day${daysOverdue(defect, criteria) === 1 ? "" : "s"}`}
                        >
                          OVERDUE {daysOverdue(defect, criteria)}d
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="p-3 text-right">
                    <div className="flex items-center justify-end gap-3">
                      <Link href={`/dashboard/defects/${defect.id}`} className="text-xs text-text2 hover:text-primary underline flex items-center justify-end gap-1">
                         <FileText size={14}/> Details
                      </Link>
                      {isAdminOrOwner(viewerRole) ? (
                        <button
                          type="button"
                          onClick={() => setDefectToDelete(defect)}
                          aria-label={`Delete defect ${defect.id}`}
                          title="Delete"
                          className="inline-flex items-center gap-1 text-xs font-bold text-danger hover:underline"
                        >
                          <Trash2 size={13} /> <span className="hidden sm:inline">Delete</span>
                        </button>
                      ) : null}
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <div className="space-y-4 md:hidden">
        {loading ? (
          <SkListRows count={4} />
        ) : filteredDefects.length === 0 ? (
          <div className="empty-state">
            <p className="font-semibold text-textDefault">No internal records found.</p>
            <p className="mt-1 text-sm text-text3">Try a different search or filter, or record a new defect.</p>
            <Link href="/dashboard/defects/new" className="mt-4 inline-block rounded-lg border border-primary bg-primary/10 px-4 py-2 text-sm font-semibold text-primary hover:bg-primary/15">
              Record a defect
            </Link>
          </div>
        ) : (
          filteredDefects.map((defect) => (
            <article key={defect.id} className="glass-panel rounded-xl overflow-hidden">
              <div className="px-4 py-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <h2 className="min-w-0 flex-1 text-base font-bold leading-snug text-textDefault">
                    {defect.title}
                  </h2>
                  <div className="flex flex-wrap justify-end gap-1">
                    <span className={`badge ${STATUS_BADGE[defect.status] ?? "badge-neutral"}`}>
                      {STATUS_LABEL[defect.status] ?? defect.status.replace(/_/g, " ")}
                    </span>
                    {isOverdue(defect, criteria) && (
                      <span className="badge badge-danger">
                        OVERDUE {daysOverdue(defect, criteria)}d
                      </span>
                    )}
                  </div>
                </div>
                <div className="mt-2">{getSeverityBadge(defect.severity)}</div>
                <dl className="mt-3 space-y-1 text-xs text-text2">
                  <div className="flex gap-2"><dt className="w-16 shrink-0 font-semibold text-text3">ID</dt><dd className="font-mono">{defect.id}</dd></div>
                  <div className="flex gap-2"><dt className="w-16 shrink-0 font-semibold text-text3">Category</dt><dd>{boardCategory(defect.category) ?? "General"}</dd></div>
                  <div className="flex gap-2"><dt className="w-16 shrink-0 font-semibold text-text3">Zone</dt><dd>{defect.campus_zones?.name || "Unmapped"}</dd></div>
                  <div className="flex gap-2"><dt className="w-16 shrink-0 font-semibold text-text3">Officer</dt><dd>{defect.assignee?.full_name || "Unassigned"}</dd></div>
                  <div className="flex gap-2"><dt className="w-16 shrink-0 font-semibold text-text3">Reported</dt><dd>{new Date(defect.created_at).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}</dd></div>
                  <div className="flex gap-2"><dt className="w-16 shrink-0 font-semibold text-text3">Location</dt><dd>
                    {defect.location_lat && defect.location_lng ? (
                      <DirectionsButton
                        lat={defect.location_lat}
                        lng={defect.location_lng}
                        label={defect.title}
                        className="inline-flex items-center gap-1 font-mono text-primary hover:underline"
                      >
                        <MapIcon size={12} /> Directions
                      </DirectionsButton>
                    ) : (
                      <span className="text-text3">Location not recorded</span>
                    )}
                  </dd></div>
                </dl>
                <Link
                  href={`/dashboard/defects/${defect.id}`}
                  className="btn btn-outline mt-4 w-full"
                >
                  <FileText size={14} /> Open details
                </Link>
                {isAdminOrOwner(viewerRole) ? (
                  <button
                    type="button"
                    onClick={() => setDefectToDelete(defect)}
                    className="mt-2 inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-danger/40 bg-danger/10 px-4 py-2 text-sm font-bold text-danger transition-colors hover:bg-danger/15"
                  >
                    <Trash2 size={14} /> Delete defect
                  </button>
                ) : null}
              </div>
            </article>
          ))
        )}
      </div>

      <ConfirmDialog
        open={defectToDelete !== null}
        title="Delete this defect?"
        description="This permanently removes the defect from the tracker and the map, along with its public comments, status history and assessments. Evidence linked to it is kept but unlinked. This cannot be undone."
        confirmLabel="Yes, delete"
        busy={deletingDefect}
        onConfirm={() => {
          const target = defectToDelete;
          if (target) void deleteDefect(target);
        }}
        onClose={() => setDefectToDelete(null)}
      />
    </div>
  );
}

