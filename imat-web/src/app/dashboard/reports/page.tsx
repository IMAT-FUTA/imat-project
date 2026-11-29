"use client";

import { Suspense, useEffect, useState } from "react";
import { createSupabaseClient } from "@/lib/supabase/client";
import { FileText, Eye, Plus, Loader2, Search } from "lucide-react";
import Link from "next/link";
import { format, formatDistanceToNow } from "date-fns";
import { Breadcrumbs } from "@/components/layout/Breadcrumbs";
import FilterChips from "@/components/list/FilterChips";
import EmptyState from "@/components/ui/EmptyState";
import { useListUrlState } from "@/lib/useListUrlState";
import ReturnedBadge from "@/components/lastVisit/ReturnedBadge";
import { canApproveContent } from "@/lib/access";

type ReportRecord = {
  id: string;
  title: string;
  period_start: string;
  period_end: string;
  status: string;
  created_at: string;
  authored_by: { full_name: string } | null;
  author_id: string | null;
  review_note: string | null;
  defects_included: string[];
};

export default function ReportsMasterlist() {
  return (
    <Suspense fallback={<div className="p-12 text-center text-text3 font-mono">Loading reports…</div>}>
      <ReportsMasterlistContent />
    </Suspense>
  );
}

function ReportsMasterlistContent() {
  const [reports, setReports] = useState<ReportRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [userId, setUserId] = useState<string | null>(null);
  const [isApprover, setIsApprover] = useState(false);
  // Search + status live in the URL (?q=&status=) so Back, refresh, and a
  // shared link restore the list. "my_drafts" is the author's own drafts
  // and pending items — the quick filter for "where is the thing I saved".
  const [urlFilters, updateUrlFilters, resetUrlFilters] = useListUrlState(
    { q: "", status: "all" },
    { allowed: { status: ["all", "published", "pending", "draft", "my_drafts"] } },
  );
  const query = urlFilters.q;
  const setQuery = (value: string) => updateUrlFilters({ q: value });
  const activeStatus = urlFilters.status;
  const setActiveStatus = (value: string) => updateUrlFilters({ status: value });

  useEffect(() => {
    const fetchReports = async () => {
      const supabase = createSupabaseClient();
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (session?.user.id) {
        setUserId(session.user.id);
        const { data: profile } = await supabase
          .from("users")
          .select("role")
          .eq("id", session.user.id)
          .maybeSingle();
        setIsApprover(canApproveContent(profile?.role));
      }
      const { data, error } = await supabase
        .from("reports")
        .select(`
          id, 
          title, 
          period_start, 
          period_end, 
          status, 
          created_at, 
          author_id:authored_by,
          review_note,
          defects_included,
          authored_by:users!reports_authored_by_fkey(full_name)
        `)
        .order("created_at", { ascending: false });

      if (data && !error) {
        setReports(data as unknown as ReportRecord[]);
      }
      setLoading(false);
    };

    fetchReports();
  }, []);

   return (
     <div className="mx-auto max-w-7xl px-4 py-6 animate-in fade-in duration-500 sm:px-6">
       <Breadcrumbs className="mb-8" />
       <div className="mb-8 flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl md:text-3xl font-bold text-textDefault mb-2 flex items-center gap-2">
             <FileText className="text-primary"/> Engineering Reports
          </h1>
          <p className="text-text2">
            Quarterly and Biannual PDF assessment reports for the Works & Physical Planning Department.
          </p>
        </div>
        
        <Link href="/dashboard/reports/new" className="bg-primary hover:brightness-110 text-white font-bold px-4 py-2 rounded-lg transition-colors flex items-center gap-2 text-sm">
          <Plus size={16} /> Generate New Report
        </Link>
      </div>

      {loading ? (
        <div className="glass-panel rounded-xl p-8 text-center">
          <Loader2 size={28} className="mx-auto mb-3 animate-spin text-primary" />
          <p className="text-sm text-text3">Loading reports…</p>
        </div>
      ) : reports.length === 0 ? (
        <EmptyState
          title="No reports yet"
          body="Generate your first assessment report for the Works Department — pick a period and the defects inside it are compiled into a PDF."
          action={
            <Link href="/dashboard/reports/new" className="inline-block rounded-lg border border-primary bg-primary/10 px-4 py-2 text-sm font-semibold text-primary hover:bg-primary/15">
              Generate a report
            </Link>
          }
        />
      ) : (
      <>
      <p className="mb-4 text-sm text-text3">
        {reports.length} report{reports.length === 1 ? "" : "s"} in the masterlist.
      </p>
      <div className="mb-4">
        <FilterChips
          chips={[
            { id: "all", label: "All", count: reports.length },
            { id: "my_drafts", label: "My drafts", count: reports.filter((r) => r.author_id === userId && r.status !== "published").length },
            { id: "published", label: "Published", count: reports.filter((r) => r.status === "published").length },
            { id: "pending", label: "Pending approval", count: reports.filter((r) => r.status === "pending_approval").length },
            { id: "draft", label: "Draft", count: reports.filter((r) => r.status !== "published" && r.status !== "pending_approval").length },
          ]}
          activeId={activeStatus}
          onChange={setActiveStatus}
          ariaLabel="Filter reports by status"
        />
      </div>
      <div className="relative mb-4">
        <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-text3" />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search by title or author…"
          aria-label="Search reports by title or author"
          className="w-full rounded-lg border border-soft bg-bg p-3 pl-9 text-textDefault placeholder-text3 focus:border-primary focus:outline-none"
        />
      </div>
      {(() => {
        const q = query.trim().toLowerCase();
        const filtered = reports.filter((r) => {
          if (activeStatus === "published" && r.status !== "published") return false;
          if (activeStatus === "pending" && r.status !== "pending_approval") return false;
          if (activeStatus === "draft" && (r.status === "published" || r.status === "pending_approval")) return false;
          if (activeStatus === "my_drafts" && (r.author_id !== userId || r.status === "published")) return false;
          if (!q) return true;
          return r.title.toLowerCase().includes(q) || (r.authored_by?.full_name ?? "").toLowerCase().includes(q);
        });
        if (filtered.length === 0) {
          return (
            <EmptyState
              title="No reports match these filters"
              body="Try a different search or status."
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
          );
        }
        return (
      <>
      {/* Desktop: table. Phones: stacked cards. */}
      <div className="glass-panel overflow-x-auto rounded-xl hidden md:block">
        <table className="w-full text-left border-collapse min-w-[720px]">
          <thead>
            <tr className="bg-bg border-b border-soft font-mono text-[10px] uppercase text-text3 tracking-wider">
              <th className="p-4 font-medium">Report Details</th>
              <th className="p-4 font-medium">Period</th>
              <th className="p-4 font-medium">Author</th>
              <th className="p-4 font-medium">Status</th>
              <th className="p-4 font-medium">Defects</th>
              <th className="p-4 font-medium text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-borderDark/50 text-sm text-textDefault">
            {filtered.map(report => (
                <tr key={report.id} className="hover:bg-bg/50 transition-colors">
                  <td className="p-4">
                    <div className="font-bold text-textDefault">{report.title}</div>
                    {report.status === "draft" && report.review_note && (report.author_id === userId || isApprover) && (
                      <div className="mt-2 flex flex-wrap items-center gap-2">
                        <ReturnedBadge />
                        <span className="text-xs text-text2">{report.review_note}</span>
                      </div>
                    )}
                    <div className="text-[10px] text-text3 mt-1 uppercase">{formatDistanceToNow(new Date(report.created_at))} ago</div>
                  </td>
                  <td className="p-4 text-text2 text-xs">
                    {format(new Date(report.period_start), "MMM d, yyyy")} –{" "}
                    {format(new Date(report.period_end), "MMM d, yyyy")}
                  </td>
                  <td className="p-4 text-text2">
                    {report.authored_by?.full_name || "Unknown Author"}
                  </td>
                  <td className="p-4">
                     {report.status === 'published' ? (
                       <span className="bg-success/20 text-success border border-success/30 px-2 py-0.5 rounded font-bold font-mono text-xs">PUBLISHED</span>
                     ) : report.status === 'pending_approval' ? (
                       <span className="bg-accent/10 text-accent border border-accent/30 px-2 py-0.5 rounded font-bold font-mono text-xs">PENDING APPROVAL</span>
                     ) : (
                       <span className="bg-warningDim text-warning border border-warning/30 px-2 py-0.5 rounded font-bold font-mono text-xs">DRAFT</span>
                     )}
                  </td>
                  <td className="p-4 text-text2">
                    {report.defects_included.length} Incidents
                  </td>
                  <td className="p-4 text-right">
                    <Link href={`/dashboard/reports/${report.id}`} className="text-xs text-primary hover:text-primary dark:hover:text-primary font-bold underline flex items-center justify-end gap-1">
                       <Eye size={14}/> View report
                    </Link>
                  </td>
                </tr>
              ))}
          </tbody>
        </table>
      </div>

      <div className="space-y-4 md:hidden">
        {filtered.map((report) => (
          <article key={report.id} className="glass-panel rounded-xl p-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <h2 className="min-w-0 flex-1 text-base font-bold leading-snug text-textDefault">
                {report.title}
              </h2>
              {report.status === "published" ? (
                <span className="bg-success/20 text-success border border-success/30 px-2 py-0.5 rounded font-bold font-mono text-xs">PUBLISHED</span>
              ) : report.status === "pending_approval" ? (
                <span className="bg-accent/10 text-accent border border-accent/30 px-2 py-0.5 rounded font-bold font-mono text-xs">PENDING APPROVAL</span>
              ) : (
                <span className="bg-warningDim text-warning border border-warning/30 px-2 py-0.5 rounded font-bold font-mono text-xs">DRAFT</span>
              )}
            </div>
            {report.status === "draft" && report.review_note && (report.author_id === userId || isApprover) && (
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <ReturnedBadge />
                <span className="text-xs text-text2">{report.review_note}</span>
              </div>
            )}
            <dl className="mt-3 space-y-1 text-xs text-text2">
              <div className="flex gap-2"><dt className="w-16 shrink-0 font-semibold text-text3">Period</dt><dd>{format(new Date(report.period_start), "MMM d, yyyy")} – {format(new Date(report.period_end), "MMM d, yyyy")}</dd></div>
              <div className="flex gap-2"><dt className="w-16 shrink-0 font-semibold text-text3">Author</dt><dd>{report.authored_by?.full_name || "Unknown Author"}</dd></div>
              <div className="flex gap-2"><dt className="w-16 shrink-0 font-semibold text-text3">Defects</dt><dd>{report.defects_included.length} incidents</dd></div>
              <div className="flex gap-2"><dt className="w-16 shrink-0 font-semibold text-text3">Created</dt><dd>{format(new Date(report.created_at), "MMM d, yyyy")}</dd></div>
            </dl>
            <Link
              href={`/dashboard/reports/${report.id}`}
              className="btn btn-outline mt-4 w-full"
            >
              <Eye size={14} /> View report
            </Link>
          </article>
        ))}
      </div>
      </>
        );
      })()}
      </>
      )}
    </div>
  );
}

