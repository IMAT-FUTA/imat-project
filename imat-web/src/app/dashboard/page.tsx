"use client";

import { useEffect, useState } from "react";
import { createSupabaseClient } from "@/lib/supabase/client";
import { AlertTriangle, BookOpen, CheckCircle, Clock, FileText, Gauge, MapPin, Megaphone, Activity, Newspaper, ClipboardCheck, Inbox, Users } from "lucide-react";
import Link from "next/link";
import { canEditContent, canApproveContent, canReviewApplications } from "@/lib/access";
import { toRoleLabel } from "@/lib/roleHierarchy";
import { useSiteStats } from "@/hooks/useSiteStats";
import { Breadcrumbs } from "@/components/layout/Breadcrumbs";
import SinceLastVisitLine from "@/components/lastVisit/SinceLastVisitLine";
import ContinueStrip from "@/components/dashboard/ContinueStrip";

export default function DashboardPage() {
  // No default role: starting as "admin" flashed admin-only cards to every
  // member for a beat before the real role loaded.
  const [role, setRole] = useState<string | null>(null);
  const [userId, setUserId] = useState<string | null>(null);
  const [pendingApprovals, setPendingApprovals] = useState(0);
  const [returnedCounts, setReturnedCounts] = useState({ news: 0, wiki: 0, evidence: 0, reports: 0 });
  const [recentActivity, setRecentActivity] = useState<{ id: string; title: string; created_at: string }[]>([]);
  // "Your recent activity": the member's own actions plus status changes
  // on defects they reported or follow — the personal half of the global
  // list below.
  const [myRecentActivity, setMyRecentActivity] = useState<{ id: string; title: string; created_at: string }[]>([]);
  useEffect(() => {
    if (!userId) return;
    const fetchMine = async () => {
      const supabase = createSupabaseClient();
      const [mine, reportedDefects, follows] = await Promise.all([
        supabase.from("activity_logs").select("id, title, created_at").eq("actor_id", userId).order("created_at", { ascending: false }).limit(5),
        supabase.from("defects").select("id").eq("reported_by", userId),
        supabase.from("defect_follows").select("defect_id").eq("user_id", userId),
      ]);
      const defectIds = [
        ...new Set([
          ...((reportedDefects.data ?? []) as Array<{ id: string }>).map((row) => row.id),
          ...((follows.data ?? []) as Array<{ defect_id: string }>).map((row) => row.defect_id),
        ]),
      ];
      type ActivityRow = { id: string; title: string; created_at: string };
      let statusEvents: ActivityRow[] = [];
      if (defectIds.length > 0) {
        const { data } = await supabase
          .from("activity_logs")
          .select("id, title, created_at")
          .eq("event_type", "defect_status_updated")
          .in("entity_id", defectIds)
          .order("created_at", { ascending: false })
          .limit(5);
        statusEvents = (data ?? []) as ActivityRow[];
      }
      const merged = [...((mine.data ?? []) as ActivityRow[]), ...statusEvents]
        .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
        .filter((item, index, arr) => arr.findIndex((other) => other.id === item.id) === index)
        .slice(0, 5);
      setMyRecentActivity(merged);
    };
    fetchMine();
  }, [userId]);
  const { stats, loading } = useSiteStats(15000);
  
  useEffect(() => {
    const fetchUserAndStats = async () => {
      const supabase = createSupabaseClient();
      const { data: { session } } = await supabase.auth.getSession();
      
      if (session) {
        setUserId(session.user.id);
        const { data } = await supabase.from("users").select("role").eq("id", session.user.id).single();
        if (data) setRole(data.role);
      }
    };
    fetchUserAndStats();
  }, []);

  // "Returned for changes" for the AUTHOR, not just approvers: the
  // member's own drafts that an approver sent back with a note. Each
  // count links to the manager where the item waits to be fixed.
  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    const fetchReturned = async () => {
      const supabase = createSupabaseClient();
      const [news, wiki, evidence, reports] = await Promise.all([
        supabase
          .from("announcements")
          .select("id", { count: "exact", head: true })
          .eq("status", "draft")
          .not("review_note", "is", null)
          .or(`author_id.eq.${userId},submitted_by.eq.${userId}`),
        supabase
          .from("wiki_pages")
          .select("id", { count: "exact", head: true })
          .eq("status", "draft")
          .not("review_note", "is", null)
          .eq("author_id", userId),
        supabase
          .from("evidence_gallery")
          .select("id", { count: "exact", head: true })
          .eq("status", "draft")
          .not("review_note", "is", null)
          .eq("created_by", userId),
        supabase
          .from("reports")
          .select("id", { count: "exact", head: true })
          .eq("status", "draft")
          .not("review_note", "is", null)
          .eq("authored_by", userId),
      ]);
      if (!cancelled) {
        setReturnedCounts({
          news: news.count ?? 0,
          wiki: wiki.count ?? 0,
          evidence: evidence.count ?? 0,
          reports: reports.count ?? 0,
        });
      }
    };
    void fetchReturned();
    return () => {
      cancelled = true;
    };
  }, [userId]);

  // Pending approvals (approvers only) and the latest activity, for the
  // quick-action cards and the recent-activity strip below.
  useEffect(() => {
    const fetchExtras = async () => {
      const supabase = createSupabaseClient();
      const [news, evidence, wiki, activity] = await Promise.all([
        supabase.from("announcements").select("id", { count: "exact", head: true }).eq("status", "pending_approval"),
        supabase.from("evidence_gallery").select("id", { count: "exact", head: true }).eq("status", "pending_approval"),
        supabase.from("wiki_pages").select("id", { count: "exact", head: true }).eq("status", "pending_approval"),
        supabase.from("activity_logs").select("id, title, created_at").order("created_at", { ascending: false }).limit(5),
      ]);
      setPendingApprovals((news.count ?? 0) + (evidence.count ?? 0) + (wiki.count ?? 0));
      if (activity.data) setRecentActivity(activity.data);
    };
    fetchExtras();
  }, []);

  return (
    <div className="space-y-4 animate-in fade-in duration-500 sm:space-y-8">
      <Breadcrumbs className="mb-2" />
      
      <div className="hero-panel mb-4 p-4 sm:p-6 sm:mb-8">
        <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
          <div>
            <div className="mb-3 inline-flex items-center gap-2 rounded border border-accent/40 bg-accent/10 px-3 py-1 font-mono text-[10px] font-black uppercase tracking-[0.18em] text-accent">
              <Gauge size={13} /> Internal Operations Console
            </div>
            <h1 className="text-2xl font-black text-textDefault md:text-4xl">Infrastructure Control Board</h1>
          </div>
          <p className="max-w-xl text-sm leading-relaxed text-text2">
            Monitor active reports, move defects through assessment, and publish evidence-backed updates.
          </p>
        </div>
      </div>

      <p className="text-xs text-text3">All counts are all-time totals. Tap a tile to open the matching list.</p>
      <SinceLastVisitLine variant="dashboard" />
      <ContinueStrip userId={userId} />
      {(() => {
        const returnedTotal =
          returnedCounts.news + returnedCounts.wiki + returnedCounts.evidence + returnedCounts.reports;
        if (returnedTotal === 0) return null;
        const links = [
          returnedCounts.news > 0 && { href: "/dashboard/news", label: `${returnedCounts.news} broadcast${returnedCounts.news === 1 ? "" : "s"}` },
          returnedCounts.wiki > 0 && { href: "/dashboard/wiki", label: `${returnedCounts.wiki} wiki page${returnedCounts.wiki === 1 ? "" : "s"}` },
          returnedCounts.evidence > 0 && { href: "/dashboard/evidence", label: `${returnedCounts.evidence} evidence item${returnedCounts.evidence === 1 ? "" : "s"}` },
          returnedCounts.reports > 0 && { href: "/dashboard/reports", label: `${returnedCounts.reports} report${returnedCounts.reports === 1 ? "" : "s"}` },
        ].filter((entry): entry is { href: string; label: string } => Boolean(entry));
        return (
          <div className="rounded-xl border border-warning/40 bg-warning/10 px-4 py-3 text-sm text-textDefault">
            <span className="font-bold">
              {returnedTotal} of your item{returnedTotal === 1 ? " was" : "s were"} returned for changes —{" "}
            </span>
            fix {returnedTotal === 1 ? "it" : "them"} and resubmit:{" "}
            {links.map((entry, index) => (
              <span key={entry.href}>
                {index > 0 && ", "}
                <Link href={entry.href} className="font-semibold text-primary hover:underline">
                  {entry.label}
                </Link>
              </span>
            ))}
          </div>
        );
      })()}
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4 md:gap-6">
        <Link href="/dashboard/defects?status=reported" className="kpi-tile flex flex-col items-center rounded-lg p-3 text-center transition-transform hover:-translate-y-0.5 sm:p-4 md:p-6">
          <div className="mb-2 flex h-8 w-8 items-center justify-center rounded-md border border-danger/25 bg-danger/10 text-danger md:mb-4 md:h-12 md:w-12"><Clock size={16} className="md:hidden" /><Clock size={24} className="hidden md:block" /></div>
          <div className="text-2xl md:text-3xl font-bold text-textDefault mb-1">{loading ? <span className="skeleton-shimmer inline-block h-8 w-14 rounded" /> : stats.reported}</div>
          <div className="text-[10px] sm:text-xs md:text-sm text-text3 font-mono uppercase tracking-wider leading-tight">Defects Reported</div>
         </Link>
        <Link href="/dashboard/defects?status=assessed" className="kpi-tile flex flex-col items-center rounded-lg p-3 text-center transition-transform hover:-translate-y-0.5 sm:p-4 md:p-6">
          <div className="mb-2 flex h-8 w-8 items-center justify-center rounded-md border border-warning/25 bg-warning/10 text-warning md:mb-4 md:h-12 md:w-12"><AlertTriangle size={16} className="md:hidden" /><AlertTriangle size={24} className="hidden md:block" /></div>
          <div className="text-2xl md:text-3xl font-bold text-textDefault mb-1">{loading ? <span className="skeleton-shimmer inline-block h-8 w-14 rounded" /> : stats.underAssessment}</div>
          <div className="text-[10px] sm:text-xs md:text-sm text-text3 font-mono uppercase tracking-wider leading-tight">Under Assessment</div>
         </Link>
        <Link href="/dashboard/defects?status=resolved" className="kpi-tile flex flex-col items-center rounded-lg p-3 text-center transition-transform hover:-translate-y-0.5 sm:p-4 md:p-6">
          <div className="mb-2 flex h-8 w-8 items-center justify-center rounded-md border border-success/25 bg-success/10 text-success md:mb-4 md:h-12 md:w-12"><CheckCircle size={16} className="md:hidden" /><CheckCircle size={24} className="hidden md:block" /></div>
          <div className="text-2xl md:text-3xl font-bold text-textDefault mb-1">{loading ? <span className="skeleton-shimmer inline-block h-8 w-14 rounded" /> : stats.resolved}</div>
          <div className="text-[10px] sm:text-xs md:text-sm text-text3 font-mono uppercase tracking-wider leading-tight">Resolved Issues</div>
         </Link>
        <Link href="/dashboard/directory" className="kpi-tile flex flex-col items-center rounded-lg p-3 text-center transition-transform hover:-translate-y-0.5 sm:p-4 md:p-6">
          <div className="mb-2 flex h-8 w-8 items-center justify-center rounded-md border border-primary/25 bg-primary/10 text-primary md:mb-4 md:h-12 md:w-12"><Users size={16} className="md:hidden" /><Users size={24} className="hidden md:block" /></div>
          <div className="text-2xl md:text-3xl font-bold text-textDefault mb-1">{loading ? <span className="skeleton-shimmer inline-block h-8 w-14 rounded" /> : stats.activeMembers}</div>
          <div className="text-[10px] sm:text-xs md:text-sm text-text3 font-mono uppercase tracking-wider leading-tight">Active Members</div>
         </Link>
      </div>

      <div>
         <h2 className="mb-6 border-b border-soft pb-2 text-xl font-black text-textDefault">Quick Actions{role ? ` — ${toRoleLabel(role)}` : ""}</h2>
         
         <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            
            {/* Action Cards that depend on role */}
            {role && ['field_officer', 'admin', 'owner', 'technical_officer'].includes(role) && (
              <Link href="/dashboard/defects/new" className="group card card-hover block p-6 hover:border-accent">
                 <div className="flex items-center gap-3 mb-3 text-primary">
                    <MapPin size={20} />
                    <strong className="text-lg">Log New Field Assessment</strong>
                 </div>
                 <p className="text-sm text-text2 leading-relaxed">
                   Submit a comprehensive engineering assessment with photos, severity rating, and location data.
                 </p>
              </Link>
            )}

            {role && ['documentation_officer', 'admin', 'owner'].includes(role) && (
              <Link href="/dashboard/reports/new" className="group card card-hover block p-6 hover:border-primary">
                 <div className="flex items-center gap-3 mb-3 text-primary">
                    <FileText size={20} />
                    <strong className="text-lg">Generate Report</strong>
                 </div>
                 <p className="text-sm text-text2 leading-relaxed">
                   Compile a PDF report of recent assessments using the Structural Health Rating algorithm.
                 </p>
              </Link>
            )}

            {role && ['advocacy_officer', 'president', 'admin', 'owner'].includes(role) && (
              <Link href="/dashboard/campaigns/new" className="group card card-hover block p-6 hover:border-accent">
                 <div className="flex items-center gap-3 mb-3 text-accent">
                    <Megaphone size={20} />
                    <strong className="text-lg">Broadcast Campaign</strong>
                 </div>
                 <p className="text-sm text-text2 leading-relaxed">
                   Publish a public advocacy campaign regarding resolved infrastructure tasks.
                 </p>
              </Link>
            )}

              <Link href="/dashboard/wiki" className="group card card-hover block p-6 hover:border-success">
                <div className="flex items-center gap-3 mb-3 text-success">
                  <BookOpen size={20} />
                  <strong className="text-lg">Knowledge Base</strong>
                </div>
                <p className="text-sm text-text2 leading-relaxed">
                  Read or maintain project runbooks, decisions, and operational notes.
                </p>
              </Link>


            {role && canEditContent(role) && (
              <Link href="/dashboard/news" className="group card card-hover block p-6 hover:border-primary">
                 <div className="flex items-center gap-3 mb-3 text-primary">
                    <Newspaper size={20} />
                    <strong className="text-lg">Manage Newsroom</strong>
                 </div>
                 <p className="text-sm text-text2 leading-relaxed">
                   Update, publish, or remove broadcasts and keep notification feeds in sync.
                 </p>
              </Link>
            )}
            {role && canApproveContent(role) && (
              <Link href="/dashboard/approvals" className="group card card-hover block p-6 hover:border-warning">
                <div className="flex items-center gap-3 mb-3 text-warning">
                  <ClipboardCheck size={20} />
                  <strong className="text-lg">Review Approvals</strong>
                  {pendingApprovals > 0 ? (
                    <span className="ml-auto rounded-full bg-warning px-2 py-0.5 text-xs font-bold text-black">{pendingApprovals} waiting</span>
                  ) : null}
                </div>
                <p className="text-sm text-text2 leading-relaxed">
                  {pendingApprovals > 0
                    ? `${pendingApprovals} news, wiki or evidence item${pendingApprovals === 1 ? "" : "s"} waiting for a decision.`
                    : "News, wiki and evidence submissions waiting for an owner or admin decision."}
                </p>
              </Link>
            )}

            {role && (
              <Link href="/dashboard/evidence" className="group card card-hover block p-6 hover:border-success">
                <div className="flex items-center gap-3 mb-3 text-success">
                  <CheckCircle size={20} />
                  <strong className="text-lg">Evidence Gallery</strong>
                </div>
                <p className="text-sm text-text2 leading-relaxed">
                  Before-and-after proof of resolved defects, with the defect each set belongs to.
                </p>
              </Link>
            )}

            {role && canReviewApplications(role) && (
              <Link href="/dashboard/applications" className="group card card-hover block p-6 hover:border-primary">
                <div className="flex items-center gap-3 mb-3 text-primary">
                  <Users size={20} />
                  <strong className="text-lg">Review Applications</strong>
                </div>
                <p className="text-sm text-text2 leading-relaxed">
                  Read, accept or reject membership applications and export the list.
                </p>
              </Link>
            )}

            {role && (
              <Link href="/dashboard/contact-messages" className="group card card-hover block p-6 hover:border-accent">
                <div className="flex items-center gap-3 mb-3 text-accent">
                  <Inbox size={20} />
                  <strong className="text-lg">Contact Messages</strong>
                </div>
                <p className="text-sm text-text2 leading-relaxed">
                  Messages sent through the public contact form, with read and delete controls.
                </p>
              </Link>
            )}

              <Link href="/dashboard/activity" className="group card card-hover block p-6 hover:border-warning">
                <div className="flex items-center gap-3 mb-3 text-warning">
                  <Activity size={20} />
                  <strong className="text-lg">Activity Timeline</strong>
                </div>
                <p className="text-sm text-text2 leading-relaxed">
                  Inspect the automated history of system actions across the platform.
                </p>
              </Link>

         </div>
      </div>

      <div>
        <div className="mb-4 flex items-baseline justify-between border-b border-soft pb-2">
          <h2 className="text-xl font-black text-textDefault">Your recent activity</h2>
          <Link href="/dashboard/activity" className="text-sm font-semibold text-primary hover:underline">View all →</Link>
        </div>
        {myRecentActivity.length === 0 ? (
          <p className="text-sm text-text3">Nothing of yours yet — your actions and updates on defects you reported or follow will show up here.</p>
        ) : (
          <ul className="divide-y divide-borderDark/50">
            {myRecentActivity.map((item) => (
              <li key={item.id} className="flex items-baseline justify-between gap-4 py-2 text-sm">
                <span className="text-textDefault">{item.title}</span>
                <span className="shrink-0 text-xs text-text3">
                  {new Date(item.created_at).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div>
        <div className="mb-4 flex items-baseline justify-between border-b border-soft pb-2">
          <h2 className="text-xl font-black text-textDefault">Recent Activity</h2>
          <Link href="/dashboard/activity" className="text-sm font-semibold text-primary hover:underline">View all →</Link>
        </div>
        {recentActivity.length === 0 ? (
          <p className="text-sm text-text3">No recent activity yet.</p>
        ) : (
          <ul className="divide-y divide-borderDark/50">
            {recentActivity.map((item) => (
              <li key={item.id} className="flex items-baseline justify-between gap-4 py-2 text-sm">
                <span className="text-textDefault">{item.title}</span>
                <span className="shrink-0 text-xs text-text3">
                  {new Date(item.created_at).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>

    </div>
  );
}

