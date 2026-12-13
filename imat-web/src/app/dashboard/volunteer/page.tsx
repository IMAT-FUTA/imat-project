"use client";

import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { createSupabaseClient } from "@/lib/supabase/client";
import { toast } from "react-hot-toast";
import { Clock, Loader2, Pencil, Trash2, Search, Check, X, ShieldCheck, ShieldOff, Trophy } from "lucide-react";
import { Breadcrumbs } from "@/components/layout/Breadcrumbs";
import ConfirmDialog from "@/components/ui/ConfirmDialog";
import EmptyState from "@/components/ui/EmptyState";
import FilterChips from "@/components/list/FilterChips";
import MobileFilterPanel from "@/components/ui/MobileFilterPanel";
import { isAdminOrOwner } from "@/lib/access";
import { toRoleLabel } from "@/lib/roleHierarchy";
import { sanitizeMultilineText, sanitizePlainText, sanitizeNumericText } from "@/lib/inputSanitizer";
import { useListUrlState } from "@/lib/useListUrlState";

type VolunteerLog = {
  id: string;
  member_id: string;
  activity_date: string;
  activity_type: string;
  hours: number;
  description: string | null;
  verified_by: string | null;
  verified_at: string | null;
  created_at: string;
};

type LeaderboardRow = {
  memberId: string;
  name: string;
  role: string;
  verifiedHours: number;
  totalHours: number;
  verifiedEntries: number;
  totalEntries: number;
};

type VolunteerStats = {
  totals: {
    totalHours: number;
    verifiedHours: number;
    pendingHours: number;
    totalEntries: number;
    verifiedEntries: number;
    memberCount: number;
  };
  leaderboard: LeaderboardRow[];
  byActivity: { activity: string; hours: number; verifiedHours: number; entries: number }[];
  byRole: { role: string; verifiedHours: number; totalHours: number; memberCount: number }[];
  verifiers: Record<string, string>;
};

function todayLocal(): string {
  return new Date().toLocaleDateString("en-CA");
}

function formatLogDate(value: string): string {
  const parsed = new Date(`${value}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return value;
  return parsed.toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

const ACTIVITY_PRESETS = [
  "Site inspection",
  "Defect assessment",
  "Drainage clearing",
  "Documentation",
  "Advocacy / awareness",
  "Report writing",
  "Meeting",
  "Other",
];

export default function VolunteerHoursPage() {
  return (
    <Suspense fallback={<div className="p-12 text-center text-text3 font-mono">Loading volunteer hours...</div>}>
      <VolunteerHoursContent />
    </Suspense>
  );
}

function VolunteerHoursContent() {
  const supabase = useMemo(() => createSupabaseClient(), []);
  const [userId, setUserId] = useState<string | null>(null);
  const [logs, setLogs] = useState<VolunteerLog[]>([]);
  const [loadingLogs, setLoadingLogs] = useState(true);
  const [saving, setSaving] = useState(false);

  const [activityDate, setActivityDate] = useState(todayLocal());
  const [activityType, setActivityType] = useState("");
  const [hours, setHours] = useState("");
  const [description, setDescription] = useState("");
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDate, setEditDate] = useState("");
  const [editType, setEditType] = useState("");
  const [editHours, setEditHours] = useState("");
  const [editDescription, setEditDescription] = useState("");
  const [editSaving, setEditSaving] = useState(false);
  const [viewerRole, setViewerRole] = useState<string | null>(null);
  const [allLogs, setAllLogs] = useState<VolunteerLog[]>([]);
  const [memberNames, setMemberNames] = useState<Record<string, { name: string; role: string }>>({});
  // My-logs search + the admin review filter/search live in the URL
  // (?q=&review=&review_q=) so Back, refresh, and a shared link restore them.
  const [urlFilters, updateUrlFilters] = useListUrlState(
    { q: "", review: "all", review_q: "" },
    { allowed: { review: ["all", "pending", "verified"] } },
  );
  const query = urlFilters.q;
  const setQuery = (value: string) => updateUrlFilters({ q: value });
  const reviewFilter = urlFilters.review;
  const setReviewFilter = (value: string) => updateUrlFilters({ review: value });
  const reviewQuery = urlFilters.review_q;
  const setReviewQuery = (value: string) => updateUrlFilters({ review_q: value });
  const [stats, setStats] = useState<VolunteerStats | null>(null);
  const [verifyingId, setVerifyingId] = useState<string | null>(null);

  const isAdmin = isAdminOrOwner(viewerRole);

  const loadLogs = useCallback(async () => {
    const {
      data: { session },
    } = await supabase.auth.getSession();
    if (!session) {
      setLoadingLogs(false);
      return;
    }
    setUserId(session.user.id);

    const { data: profile } = await supabase
      .from("users")
      .select("role")
      .eq("id", session.user.id)
      .single();
    const role = profile?.role ?? null;
    setViewerRole(role);

    const { data, error } = await supabase
      .from("volunteer_logs")
      .select("id, member_id, activity_date, activity_type, hours, description, verified_by, verified_at, created_at")
      .eq("member_id", session.user.id)
      .order("activity_date", { ascending: false })
      .order("created_at", { ascending: false });

    if (error) {
      toast.error("Could not load your volunteer hours.");
    } else {
      setLogs((data ?? []) as VolunteerLog[]);
    }
    setLoadingLogs(false);

    // Leaderboard + totals for everyone (aggregates only, no log detail).
    try {
      const res = await fetch("/api/volunteer-logs/stats");
      if (res.ok) setStats((await res.json()) as VolunteerStats);
    } catch {
      // Stats are a bonus section; the page works without them.
    }

    // Owners/admins review every member's logs. RLS already lets them
    // read all rows; members only ever see their own.
    if (isAdminOrOwner(role)) {
      const { data: allData } = await supabase
        .from("volunteer_logs")
        .select("id, member_id, activity_date, activity_type, hours, description, verified_by, verified_at, created_at")
        .order("activity_date", { ascending: false })
        .order("created_at", { ascending: false });
      setAllLogs((allData ?? []) as VolunteerLog[]);
      const { data: members } = await supabase
        .from("users")
        .select("id, full_name, role")
        .eq("status", "active");
      const names: Record<string, { name: string; role: string }> = {};
      for (const m of members ?? []) {
        names[m.id] = { name: m.full_name, role: m.role };
      }
      setMemberNames(names);
    }
  }, [supabase]);

  useEffect(() => {
    void loadLogs();
  }, [loadLogs]);

  const totalHours = logs.reduce((sum, log) => sum + Number(log.hours || 0), 0);
  const verifiedHours = logs
    .filter((log) => log.verified_by)
    .reduce((sum, log) => sum + Number(log.hours || 0), 0);
  const pendingHours = totalHours - verifiedHours;

  const searchedLogs = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return logs;
    return logs.filter(
      (log) =>
        log.activity_type.toLowerCase().includes(q) ||
        (log.description ?? "").toLowerCase().includes(q),
    );
  }, [logs, query]);

  // Month groups, newest first, each with its own subtotal.
  const monthGroups = useMemo(() => {
    const groups = new Map<string, { label: string; logs: VolunteerLog[]; hours: number }>();
    for (const log of searchedLogs) {
      const key = log.activity_date.slice(0, 7);
      const label = new Date(`${log.activity_date}T00:00:00`).toLocaleDateString(undefined, {
        month: "long",
        year: "numeric",
      });
      const group = groups.get(key) ?? { label, logs: [], hours: 0 };
      group.logs.push(log);
      group.hours += Number(log.hours || 0);
      groups.set(key, group);
    }
    return [...groups.entries()]
      .sort((a, b) => b[0].localeCompare(a[0]))
      .map(([, group]) => group);
  }, [searchedLogs]);

  // "You are #N" + the monthly goal line: the viewer's rank on the
  // leaderboard (verified hours), and this month's hours against their
  // usual month — the mean of past full months' totals. The goal line
  // uses the viewer's own unfiltered logs, not the search-filtered list.
  const myRank = useMemo(() => {
    if (!stats || !userId) return null;
    const index = stats.leaderboard.findIndex((row) => row.memberId === userId);
    return index === -1 ? null : index + 1;
  }, [stats, userId]);
  const myLeaderboardRow = useMemo(
    () => (myRank !== null && stats ? stats.leaderboard[myRank - 1] : null),
    [myRank, stats],
  );
  const monthlyGoal = useMemo(() => {
    if (logs.length === 0) return null;
    const now = new Date();
    const thisMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
    const byMonth = new Map<string, { total: number; verified: number }>();
    for (const log of logs) {
      const key = log.activity_date.slice(0, 7);
      const entry = byMonth.get(key) ?? { total: 0, verified: 0 };
      entry.total += Number(log.hours || 0);
      if (log.verified_by) entry.verified += Number(log.hours || 0);
      byMonth.set(key, entry);
    }
    const current = byMonth.get(thisMonth) ?? { total: 0, verified: 0 };
    const past = [...byMonth.entries()].filter(([key]) => key < thisMonth);
    const usual = past.length > 0 ? past.reduce((sum, [, value]) => sum + value.total, 0) / past.length : null;
    return { current, usual };
  }, [logs]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!userId) {
      toast.error("Authentication required.");
      return;
    }

    const safeType = sanitizePlainText(activityType, 120);
    const safeDescription = sanitizeMultilineText(description, 1000);
    const parsedHours = Number(sanitizeNumericText(hours, 4));

    if (!safeType) {
      toast.error("Enter what the activity was.");
      return;
    }
    if (!activityDate) {
      toast.error("Pick the date of the activity.");
      return;
    }
    if (!Number.isFinite(parsedHours) || parsedHours < 0.5 || parsedHours > 12) {
      toast.error("Enter hours between 0.5 and 12.");
      return;
    }
    // One decimal place, matching the NUMERIC(4,1) column.
    const roundedHours = Math.round(parsedHours * 10) / 10;

    setSaving(true);
    const { error } = await supabase.from("volunteer_logs").insert({
      member_id: userId,
      activity_date: activityDate,
      activity_type: safeType,
      hours: roundedHours,
      description: safeDescription || null,
    });

    if (error) {
      console.error("Volunteer log insert failed.");
      toast.error("Could not save your volunteer hours.");
      setSaving(false);
      return;
    }

    toast.success("Volunteer hours logged.");
    setActivityType("");
    setHours("");
    setDescription("");
    setActivityDate(todayLocal());
    setSaving(false);
    await loadLogs();
  };

  const startEditing = (log: VolunteerLog) => {
    setEditingId(log.id);
    setEditDate(log.activity_date);
    setEditType(log.activity_type);
    setEditHours(String(log.hours));
    setEditDescription(log.description ?? "");
  };

  const handleEditSave = async (log: VolunteerLog) => {
    const safeType = sanitizePlainText(editType, 120);
    const safeDescription = sanitizeMultilineText(editDescription, 1000);
    const parsedHours = Number(sanitizeNumericText(editHours, 4));
    if (!safeType) {
      toast.error("Enter what the activity was.");
      return;
    }
    if (!editDate) {
      toast.error("Pick the date of the activity.");
      return;
    }
    if (!Number.isFinite(parsedHours) || parsedHours < 0.5 || parsedHours > 12) {
      toast.error("Enter hours between 0.5 and 12.");
      return;
    }
    setEditSaving(true);
    // An edited entry goes back to pending verification — a verified stamp
    // must never survive a change to the hours.
    const { error } = await supabase
      .from("volunteer_logs")
      .update({
        activity_date: editDate,
        activity_type: safeType,
        hours: Math.round(parsedHours * 10) / 10,
        description: safeDescription || null,
        verified_by: null,
        verified_at: null,
      })
      .eq("id", log.id)
      .eq("member_id", userId);
    if (error) {
      toast.error("Could not save your changes.");
    } else {
      toast.success(log.verified_by ? "Entry updated — it is pending verification again." : "Entry updated.");
      setEditingId(null);
      await loadLogs();
    }
    setEditSaving(false);
  };

  const handleDelete = async () => {
    if (!deleteId) return;
    const { error } = await supabase
      .from("volunteer_logs")
      .delete()
      .eq("id", deleteId)
      .eq("member_id", userId);
    if (error) {
      toast.error("Could not delete that entry.");
    } else {
      toast.success("Entry deleted.");
      await loadLogs();
    }
    setDeleteId(null);
  };

  const handleVerify = async (log: VolunteerLog, action: "verify" | "unverify") => {
    setVerifyingId(log.id);
    try {
      const res = await fetch(`/api/volunteer-logs/${log.id}/verify`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { error?: string } | null;
        toast.error(body?.error ?? "Could not update that entry.");
      } else {
        toast.success(action === "verify" ? "Entry verified." : "Verification removed — entry is pending again.");
        await loadLogs();
      }
    } catch {
      toast.error("Could not update that entry.");
    } finally {
      setVerifyingId(null);
    }
  };

  const reviewedLogs = useMemo(() => {
    const q = reviewQuery.trim().toLowerCase();
    return allLogs.filter((log) => {
      if (reviewFilter === "pending" && log.verified_by) return false;
      if (reviewFilter === "verified" && !log.verified_by) return false;
      if (!q) return true;
      const member = memberNames[log.member_id];
      return (
        log.activity_type.toLowerCase().includes(q) ||
        (log.description ?? "").toLowerCase().includes(q) ||
        (member?.name ?? "").toLowerCase().includes(q)
      );
    });
  }, [allLogs, reviewFilter, reviewQuery, memberNames]);

  const reviewCounts = useMemo(
    () => ({
      all: allLogs.length,
      pending: allLogs.filter((log) => !log.verified_by).length,
      verified: allLogs.filter((log) => log.verified_by).length,
    }),
    [allLogs]
  );

  const formatVerifiedAt = (value: string | null) => {
    if (!value) return "";
    const parsed = new Date(value);
    if (Number.isNaN(parsed.getTime())) return "";
    return parsed.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
  };

  return (
    <div className="mx-auto max-w-4xl animate-in fade-in duration-500 pb-20">
      <Breadcrumbs className="mb-3 sm:mb-8" />

      <div className="mb-3 sm:mb-8">
        <h1 className="text-3xl font-bold text-textDefault flex items-center gap-3">
          <Clock className="text-primary" /> Volunteer Hours
        </h1>
        <p className="hidden text-text2 mt-2 sm:block">
          Log the hours you put into IMAT work — site visits, assessments, advocacy, documentation and more.
        </p>
      </div>

      <form onSubmit={handleSubmit} className="space-y-6 bg-bg2 border border-soft rounded-xl p-6 md:p-10">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <div>
            <label htmlFor="vol-date" className="block font-bold text-textDefault mb-2 uppercase tracking-wide font-mono text-xs">Date *</label>
            <input
              id="vol-date"
              required
              type="date"
              max={todayLocal()}
              className="w-full p-4 bg-bg border border-soft rounded-lg focus:border-primary focus:outline-none text-textDefault transition-colors"
              value={activityDate}
              onChange={(e) => setActivityDate(e.target.value)}
            />
          </div>

          <div>
            <label htmlFor="vol-activity" className="block font-bold text-textDefault mb-2 uppercase tracking-wide font-mono text-xs">Activity *</label>
            <input
              id="vol-activity"
              list="vol-activity-presets"
              required
              type="text"
              maxLength={100}
              placeholder="e.g. Drainage clearing, site inspection"
              className="w-full p-4 bg-bg border border-soft rounded-lg focus:border-primary focus:outline-none text-textDefault placeholder-text3 transition-colors"
              value={activityType}
              onChange={(e) => setActivityType(e.target.value)}
            />
          </div>

          <div>
            <datalist id="vol-activity-presets">
              {ACTIVITY_PRESETS.map((preset) => (
                <option key={preset} value={preset} />
              ))}
            </datalist>
            <label htmlFor="vol-hours" className="block font-bold text-textDefault mb-2 uppercase tracking-wide font-mono text-xs">Hours (0.5 – 12) *</label>
            <input
              id="vol-hours"
              required
              type="number"
              step="0.5"
              min="0.5"
              max="12"
              placeholder="e.g. 2.5"
              className="w-full p-4 bg-bg border border-soft rounded-lg focus:border-primary focus:outline-none text-textDefault placeholder-text3 transition-colors"
              value={hours}
              onChange={(e) => setHours(e.target.value)}
            />
          </div>
        </div>

        <div>
          <label htmlFor="vol-description" className="block font-bold text-textDefault mb-2 uppercase tracking-wide font-mono text-xs">Description (optional)</label>
          <textarea
            id="vol-description"
            rows={3}
            maxLength={1000}
            placeholder="What did you do, and where?"
            className="w-full p-4 bg-bg border border-soft rounded-lg focus:border-primary focus:outline-none text-textDefault placeholder-text3 transition-colors resize-none"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        </div>

        <button
          type="submit"
          disabled={saving}
          className="w-full py-4 bg-primary hover:brightness-110 text-white font-bold rounded-lg transition-all flex items-center justify-center gap-2 transform active:scale-[0.99] disabled:opacity-70 disabled:cursor-not-allowed"
        >
          {saving ? <span className="animate-pulse">Saving hours...</span> : "Log Volunteer Hours"}
        </button>
      </form>

      {stats && stats.totals.totalEntries > 0 && (
        <section className="mt-10">
          <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
            <h2 className="flex items-center gap-2 text-xl font-bold text-textDefault">
              <Trophy size={20} className="text-primary" /> Leaderboard
            </h2>
            <p className="text-sm text-text2">
              <span className="font-bold text-textDefault">{stats.totals.verifiedHours.toFixed(1)}h verified</span>
              {" of "}
              {stats.totals.totalHours.toFixed(1)}h across {stats.totals.memberCount} {stats.totals.memberCount === 1 ? "member" : "members"}
            </p>
          </div>
          <div className="grid gap-4 md:grid-cols-2">
            <div className="glass-panel rounded-xl p-4">
              <h3 className="mb-3 text-sm font-bold uppercase tracking-wider text-text3">Top contributors · verified hours</h3>
              {myRank !== null && myLeaderboardRow && (
                <p className="mb-3 rounded-lg border border-primary/30 bg-primary/10 px-3 py-2 text-sm font-semibold text-primary">
                  You are #{myRank} of {stats.leaderboard.length} · {myLeaderboardRow.verifiedHours.toFixed(1)}h verified
                </p>
              )}
              <ol className="space-y-2">
                {stats.leaderboard.slice(0, 5).map((row, i) => (
                  <li
                    key={row.memberId}
                    className={`flex items-center gap-3 rounded-lg px-2 py-1 text-sm ${row.memberId === userId ? "border border-primary/40 bg-primary/10" : ""}`}
                  >
                    <span className="w-6 shrink-0 text-center font-mono font-bold text-text3">{i + 1}</span>
                    <span className="min-w-0 flex-1 truncate font-semibold text-textDefault">
                      {row.name}
                      {row.memberId === userId && (
                        <span className="ml-2 rounded bg-primary/10 px-2 py-0.5 align-middle text-[10px] font-bold uppercase tracking-wider text-primary">You</span>
                      )}
                    </span>
                    <span className="shrink-0 text-xs text-text3">{toRoleLabel(row.role)}</span>
                    <span className="shrink-0 font-bold text-textDefault">
                      {row.verifiedHours.toFixed(1)}h <span className="font-normal text-text3">/ {row.totalHours.toFixed(1)}h</span>
                    </span>
                  </li>
                ))}
              </ol>
              {myRank !== null && myRank > 5 && myLeaderboardRow && (
                <p className="mt-3 text-xs text-text3">
                  You are #{myRank} of {stats.leaderboard.length} — {myLeaderboardRow.verifiedHours.toFixed(1)}h verified / {myLeaderboardRow.totalHours.toFixed(1)}h logged.
                </p>
              )}
            </div>
            <div className="space-y-4">
              <div className="glass-panel rounded-xl p-4">
                <h3 className="mb-3 text-sm font-bold uppercase tracking-wider text-text3">By activity</h3>
                <ul className="space-y-2">
                  {stats.byActivity.slice(0, 5).map((row) => (
                    <li key={row.activity} className="flex items-center justify-between gap-3 text-sm">
                      <span className="min-w-0 truncate text-text2">{row.activity}</span>
                      <span className="shrink-0 font-semibold text-textDefault">
                        {row.hours.toFixed(1)}h <span className="font-normal text-text3">({row.verifiedHours.toFixed(1)}h verified)</span>
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
              <div className="glass-panel rounded-xl p-4">
                <h3 className="mb-3 text-sm font-bold uppercase tracking-wider text-text3">By role</h3>
                <ul className="space-y-2">
                  {stats.byRole.slice(0, 5).map((row) => (
                    <li key={row.role} className="flex items-center justify-between gap-3 text-sm">
                      <span className="min-w-0 truncate text-text2">
                        {row.role} · {row.memberCount} {row.memberCount === 1 ? "member" : "members"}
                      </span>
                      <span className="shrink-0 font-semibold text-textDefault">
                        {row.totalHours.toFixed(1)}h <span className="font-normal text-text3">({row.verifiedHours.toFixed(1)}h verified)</span>
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        </section>
      )}

      <div className="mt-10">
        <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
          <h2 className="text-xl font-bold text-textDefault">My logged hours</h2>
          <p className="text-sm text-text2">
            Total: <span className="font-bold text-textDefault">{totalHours.toFixed(1)} hours</span>
            {logs.length > 0 ? ` across ${logs.length} ${logs.length === 1 ? "entry" : "entries"}` : ""}
            {logs.length > 0 && (
              <span className="block text-xs text-text3">
                {verifiedHours.toFixed(1)}h verified · {pendingHours.toFixed(1)}h pending verification
              </span>
            )}
            {monthlyGoal && (
              <span className="mt-1 block text-sm text-text2">
                {monthlyGoal.current.total.toFixed(1)}h this month · {monthlyGoal.current.verified.toFixed(1)}h verified
                {monthlyGoal.usual !== null && monthlyGoal.current.total < monthlyGoal.usual
                  ? ` — ${(monthlyGoal.usual - monthlyGoal.current.total).toFixed(1)}h to your usual month (${monthlyGoal.usual.toFixed(1)}h)`
                  : monthlyGoal.usual !== null
                    ? ` — past your usual month (${monthlyGoal.usual.toFixed(1)}h)`
                    : ""}
              </span>
            )}
          </p>
        </div>

        {logs.length > 0 && (
          <div className="relative mb-4">
            <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-text3" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search your entries by activity or description…"
              aria-label="Search your volunteer entries"
              className="w-full rounded-lg border border-soft bg-bg p-3 pl-9 text-textDefault placeholder-text3 focus:border-primary focus:outline-none"
            />
          </div>
        )}

        {loadingLogs ? (
          <div className="glass-panel rounded-xl p-8 text-center text-text3">
            <Loader2 size={20} className="mx-auto mb-3 animate-spin" />
            Loading your hours...
          </div>
        ) : logs.length === 0 ? (
          <EmptyState
            title="No hours logged yet"
            body="Your first entry will show up here once you log it above."
          />
        ) : searchedLogs.length === 0 ? (
          <EmptyState title="No entries match that search" body="Try a different word." />
        ) : (
          <div className="space-y-8">
            {monthGroups.map((group) => (
              <section key={group.label}>
                <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2 border-b border-soft pb-2">
                  <h3 className="text-base font-bold text-textDefault">{group.label}</h3>
                  <span className="text-sm text-text3">{group.hours.toFixed(1)}h · {group.logs.length} {group.logs.length === 1 ? "entry" : "entries"}</span>
                </div>
                <ul className="space-y-3">
                  {group.logs.map((log) => (
                    <li key={log.id} className="glass-panel rounded-xl p-4">
                      {editingId === log.id ? (
                        <div className="space-y-3">
                          <div className="grid gap-3 sm:grid-cols-3">
                            <div>
                              <label htmlFor={`edit-date-${log.id}`} className="mb-1 block text-xs font-bold uppercase tracking-wider text-text3">Date</label>
                              <input id={`edit-date-${log.id}`} type="date" max={todayLocal()} value={editDate} onChange={(e) => setEditDate(e.target.value)} className="w-full rounded-lg border border-soft bg-bg px-3 py-2 text-sm text-textDefault focus:border-primary focus:outline-none" />
                            </div>
                            <div>
                              <label htmlFor={`edit-activity-${log.id}`} className="mb-1 block text-xs font-bold uppercase tracking-wider text-text3">Activity</label>
                              <input id={`edit-activity-${log.id}`} list="vol-activity-presets" type="text" maxLength={100} value={editType} onChange={(e) => setEditType(e.target.value)} className="w-full rounded-lg border border-soft bg-bg px-3 py-2 text-sm text-textDefault focus:border-primary focus:outline-none" />
                            </div>
                            <div>
                              <label htmlFor={`edit-hours-${log.id}`} className="mb-1 block text-xs font-bold uppercase tracking-wider text-text3">Hours (0.5 – 12)</label>
                              <input id={`edit-hours-${log.id}`} type="number" step="0.5" min="0.5" max="12" value={editHours} onChange={(e) => setEditHours(e.target.value)} className="w-full rounded-lg border border-soft bg-bg px-3 py-2 text-sm text-textDefault focus:border-primary focus:outline-none" />
                            </div>
                          </div>
                          <div>
                            <label htmlFor={`edit-description-${log.id}`} className="mb-1 block text-xs font-bold uppercase tracking-wider text-text3">Description (optional)</label>
                            <textarea id={`edit-description-${log.id}`} rows={2} maxLength={1000} value={editDescription} onChange={(e) => setEditDescription(e.target.value)} className="w-full resize-none rounded-lg border border-soft bg-bg px-3 py-2 text-sm text-textDefault focus:border-primary focus:outline-none" />
                          </div>
                          {log.verified_by && (
                            <p className="text-xs text-warning">Saving this sends the entry back for verification.</p>
                          )}
                          <div className="flex gap-2">
                            <button type="button" disabled={editSaving} onClick={() => void handleEditSave(log)} aria-label="Save changes" title="Save changes" className="inline-flex items-center gap-1 rounded-lg bg-primary px-3 py-2 text-sm font-bold text-white hover:brightness-110 disabled:opacity-50">
                              <Check size={14} /> <span className="hidden sm:inline">Save</span>
                            </button>
                            <button type="button" disabled={editSaving} onClick={() => setEditingId(null)} aria-label="Cancel editing" title="Cancel" className="inline-flex items-center gap-1 rounded-lg border border-soft px-3 py-2 text-sm font-semibold text-text2 hover:text-textDefault disabled:opacity-50">
                              <X size={14} /> <span className="hidden sm:inline">Cancel</span>
                            </button>
                          </div>
                        </div>
                      ) : (
                        <>
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div className="min-w-0">
                              <p className="font-bold text-textDefault break-words">{log.activity_type}</p>
                              <p className="text-sm text-text2 mt-1">{formatLogDate(log.activity_date)}</p>
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                              <span className="rounded-full border border-soft bg-bg px-2.5 py-1 text-xs font-bold text-textDefault">
                                {Number(log.hours).toFixed(1)}h
                              </span>
                              <span
                                className={`rounded-full border px-2.5 py-1 text-[10px] font-mono uppercase tracking-wider ${
                                  log.verified_by
                                    ? "border-success/40 bg-success/10 text-success"
                                    : "border-soft bg-bg text-text3"
                                }`}
                              >
                                {log.verified_by ? "Verified" : "Pending verification"}
                              </span>
                            </div>
                          </div>
                          {log.description ? (
                            <p className="mt-2 text-sm text-text2 break-words whitespace-pre-wrap">{log.description}</p>
                          ) : null}
                          {log.verified_by && (
                            <p className="mt-2 text-xs text-text3">
                              Verified by {stats?.verifiers[log.verified_by] ?? "an admin"}
                              {formatVerifiedAt(log.verified_at) ? ` · ${formatVerifiedAt(log.verified_at)}` : ""}
                            </p>
                          )}
                          <div className="mt-3 flex gap-2 border-t border-soft pt-3">
                            <button type="button" onClick={() => startEditing(log)} aria-label="Edit entry" title="Edit" className="inline-flex items-center gap-1 rounded-lg border border-soft px-3 py-1.5 text-xs font-semibold text-text2 hover:border-primary hover:text-primary">
                              <Pencil size={12} /> <span className="hidden sm:inline">Edit</span>
                            </button>
                            <button type="button" onClick={() => setDeleteId(log.id)} aria-label="Delete entry" title="Delete" className="inline-flex items-center gap-1 rounded-lg border border-danger/30 bg-danger/10 px-3 py-1.5 text-xs font-semibold text-danger hover:bg-danger/20">
                              <Trash2 size={12} /> <span className="hidden sm:inline">Delete</span>
                            </button>
                          </div>
                        </>
                      )}
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        )}
      </div>

      {isAdmin && (
        <section className="mt-10">
          <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
            <h2 className="flex items-center gap-2 text-xl font-bold text-textDefault">
              <ShieldCheck size={20} className="text-primary" /> Review all logs
            </h2>
            <p className="text-sm text-text2">
              {reviewCounts.pending} pending · {reviewCounts.verified} verified
            </p>
          </div>

          <MobileFilterPanel
            badge={
              (reviewFilter !== "all" ? 1 : 0) +
              (reviewQuery.trim() ? 1 : 0)
            }
            summary={
              <span className="text-xs font-normal text-text3">
                {reviewedLogs.length} shown
              </span>
            }
          >
          <div className="mb-4">
            <FilterChips
              chips={[
                { id: "all", label: "All", count: reviewCounts.all },
                { id: "pending", label: "Pending", count: reviewCounts.pending },
                { id: "verified", label: "Verified", count: reviewCounts.verified },
              ]}
              activeId={reviewFilter}
              onChange={setReviewFilter}
              ariaLabel="Filter volunteer logs by verification status"
            />
          </div>

          {allLogs.length > 0 && (
            <div className="relative mb-4">
              <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-text3" />
              <input
                type="search"
                value={reviewQuery}
                onChange={(e) => setReviewQuery(e.target.value)}
                placeholder="Search by member, activity or description…"
                aria-label="Search all volunteer entries"
                className="w-full rounded-lg border border-soft bg-bg p-3 pl-9 text-textDefault placeholder-text3 focus:border-primary focus:outline-none"
              />
            </div>
          )}
          </MobileFilterPanel>

          {loadingLogs ? (
            <div className="glass-panel rounded-xl p-8 text-center text-text3">
              <Loader2 size={20} className="mx-auto mb-3 animate-spin" />
              Loading all logs...
            </div>
          ) : allLogs.length === 0 ? (
            <EmptyState
              title="No volunteer hours yet"
              body="Nothing to review — entries will show up here once members log them."
            />
          ) : reviewedLogs.length === 0 ? (
            <EmptyState title="No entries match" body="Try a different filter or word." />
          ) : (
            <ul className="space-y-3">
              {reviewedLogs.map((log) => {
                const member = memberNames[log.member_id];
                const verifierName = log.verified_by
                  ? (stats?.verifiers[log.verified_by] ?? memberNames[log.verified_by]?.name)
                  : null;
                return (
                  <li key={log.id} className="glass-panel rounded-xl p-4">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-bold text-textDefault break-words">{log.activity_type}</p>
                        <p className="mt-1 text-sm text-text2">
                          {member?.name ?? "Unknown member"}
                          {member ? ` · ${toRoleLabel(member.role)}` : ""} · {formatLogDate(log.activity_date)}
                        </p>
                        {log.verified_by && (
                          <p className="mt-1 text-xs text-text3">
                            Verified by {verifierName ?? "an admin"}
                            {formatVerifiedAt(log.verified_at) ? ` · ${formatVerifiedAt(log.verified_at)}` : ""}
                          </p>
                        )}
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="rounded-full border border-soft bg-bg px-2.5 py-1 text-xs font-bold text-textDefault">
                          {Number(log.hours).toFixed(1)}h
                        </span>
                        <span
                          className={`rounded-full border px-2.5 py-1 text-[10px] font-mono uppercase tracking-wider ${
                            log.verified_by
                              ? "border-success/40 bg-success/10 text-success"
                              : "border-soft bg-bg text-text3"
                          }`}
                        >
                          {log.verified_by ? "Verified" : "Pending"}
                        </span>
                      </div>
                    </div>
                    {log.description ? (
                      <p className="mt-2 text-sm text-text2 break-words whitespace-pre-wrap">{log.description}</p>
                    ) : null}
                    <div className="mt-3 flex gap-2 border-t border-soft pt-3">
                      {log.verified_by ? (
                        <button
                          type="button"
                          disabled={verifyingId === log.id}
                          onClick={() => void handleVerify(log, "unverify")}
                          aria-label="Remove verification"
                          title="Remove verification"
                          className="inline-flex items-center gap-1 rounded-lg border border-soft px-3 py-1.5 text-xs font-semibold text-text2 hover:border-primary hover:text-primary disabled:opacity-50"
                        >
                          <ShieldOff size={12} /> <span className="hidden sm:inline">{verifyingId === log.id ? "Working…" : "Remove verification"}</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={verifyingId === log.id}
                          onClick={() => void handleVerify(log, "verify")}
                          aria-label="Verify entry"
                          title="Verify"
                          className="inline-flex items-center gap-1 rounded-lg bg-primary px-3 py-1.5 text-xs font-bold text-white hover:brightness-110 disabled:opacity-50"
                        >
                          <ShieldCheck size={12} /> <span className="hidden sm:inline">{verifyingId === log.id ? "Verifying…" : "Verify"}</span>
                        </button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}

      <ConfirmDialog
        open={deleteId !== null}
        title="Delete this entry?"
        description="The logged hours will be removed. This cannot be undone."
        confirmLabel="Yes, delete"
        onConfirm={() => void handleDelete()}
        onClose={() => setDeleteId(null)}
      />
    </div>
  );
}
