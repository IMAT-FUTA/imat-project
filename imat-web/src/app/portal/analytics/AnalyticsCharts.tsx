"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { createSupabaseClient } from "@/lib/supabase/client";
import { hasSupabaseAuthCookie, subscribeToAuthCookieChange } from "@/lib/supabase/authCookie";
import { useTheme } from "@/components/ThemeProvider";
import {
  BarChart, Bar, AreaChart, Area, PieChart, Pie, Cell, LabelList,
  XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer
} from "recharts";
import { TrendingUp, Activity, AlertTriangle, CheckCircle, MapPin, BarChart2, Loader2, Clock, Timer, ShieldCheck, Download } from "lucide-react";
import { format, subMonths, startOfMonth } from "date-fns";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { PDFDownloadLink } from "@react-pdf/renderer";
import { AnalyticsDocument } from "@/components/pdf/AnalyticsDocument";
import { severityFilterLabel, severityLabel } from "@/lib/severity";
import { STATUS_LABEL } from "@/lib/defects";
import { useListUrlState } from "@/lib/useListUrlState";
import {
  average,
  daysOverdue,
  defectDueDate,
  formatDateShort,
  formatDurationDays,
  isOverdue,
  resolutionDays,
  targetDaysFor,
  type SlaCriteria,
} from "@/lib/sla";

type Defect = {
  id: string;
  title: string;
  category: string;
  severity: number;
  status: string;
  created_at: string;
  resolved_at: string | null;
  assigned_to: string | null;
  campus_zone_id: string;
  campus_zones: { name: string; zone_area_factor: number }[] | null;
};

type Officer = {
  id: string;
  full_name: string | null;
  role: string | null;
};

const SEVERITY_WEIGHTS: Record<number, number> = { 1: 1, 2: 2, 3: 5, 4: 10, 5: 20 };
// Chart palette — site colours only (teal primary family + green/amber/orange/red
// severity tones). No blue/cyan anywhere: the design system eradicated them.
type ChartPalette = {
  teal: string;
  green: string;
  amber: string;
  orange: string;
  red: string;
  category: Record<string, string>;
  severity: string[];
};
const chartPalette = (dark: boolean): ChartPalette => ({
  teal: dark ? "#2dd4bf" : "#0f766e",
  green: dark ? "#4ade80" : "#15803d",
  amber: dark ? "#facc15" : "#d97706",
  orange: dark ? "#fb923c" : "#ea580c",
  red: dark ? "#f87171" : "#b91c1c",
  category: {
    drainage: dark ? "#2dd4bf" : "#0f766e",
    road: dark ? "#facc15" : "#d97706",
    walkway: dark ? "#4ade80" : "#15803d",
    structure: dark ? "#f87171" : "#b91c1c",
    other: dark ? "#fb923c" : "#ea580c",
  },
  // Severity 1→5, low→high: green, teal, amber, orange, red.
  severity: [
    dark ? "#4ade80" : "#15803d",
    dark ? "#2dd4bf" : "#0f766e",
    dark ? "#facc15" : "#d97706",
    dark ? "#fb923c" : "#ea580c",
    dark ? "#f87171" : "#b91c1c",
  ],
});
// Unknown categories fall back to grey — never a category colour,
// so two slices can never share a colour.
const UNKNOWN_CATEGORY_COLOR = "#94a3b8";

export default function AnalyticsCharts() {
  const router = useRouter();
  // The page is public, but exports and dashboard links are members-only:
  // signed-in members see them, visitors get the public tracker instead.
  // Same cookie snapshot the shell uses — correct on first paint and
  // follows sign-in / sign-out live.
  const isMember = useSyncExternalStore(subscribeToAuthCookieChange, hasSupabaseAuthCookie);
  // Use the RESOLVED theme (system choice resolved against the OS): the old
  // code read `theme`, which is "system" when the user follows the OS, so
  // chart text fell back to the light colours even in dark mode.
  const { resolvedTheme } = useTheme();
  const dark = resolvedTheme === "dark";
  const palette = chartPalette(dark);
  const axisTick = dark ? "#83909c" : "#64717c";
  const labelText = dark ? "#f8fafc" : "#1e293b";
  const gridStroke = dark ? "#293744" : "#e7e0d3";
  const tooltipStyle = {
    background: dark ? "#111a22" : "#ffffff",
    border: `1px solid ${dark ? "#293744" : "#c9c0ae"}`,
    borderRadius: 8,
    color: dark ? "#c9d3dc" : "#111820",
  } as const;
  // Narrow screens get shorter charts and truncated zone labels.
  const [isNarrow, setIsNarrow] = useState(false);
  useEffect(() => {
    const media = window.matchMedia("(max-width: 640px)");
    const apply = () => setIsNarrow(media.matches);
    apply();
    media.addEventListener("change", apply);
    return () => media.removeEventListener("change", apply);
  }, []);

  const [defects, setDefects] = useState<Defect[]>([]);
  const [criteria, setCriteria] = useState<SlaCriteria[]>([]);
  const [officers, setOfficers] = useState<Officer[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  // The period lives in ?months= so a shared link re-opens the same
  // window, and Back returns to the period you were looking at.
  const [urlFilters, updateUrlFilters] = useListUrlState({ months: "12" });
  const months = [3, 6, 12].includes(Number(urlFilters.months)) ? Number(urlFilters.months) : 12;

  useEffect(() => {
    const fetch = async () => {
      const supabase = createSupabaseClient();
      const [defectsRes, criteriaRes, officersRes] = await Promise.all([
        supabase
          .from("defects")
          .select("id, title, category, severity, status, created_at, resolved_at, assigned_to, campus_zone_id, campus_zones(name, zone_area_factor)")
          .order("created_at", { ascending: true }),
        supabase
          .from("severity_criteria")
          .select("severity_level, target_resolution_days")
          .order("severity_level", { ascending: true }),
        supabase
          .from("users")
          .select("id, full_name, role")
          .eq("status", "active")
          .order("full_name", { ascending: true }),
      ]);
      if (defectsRes.error || !defectsRes.data) {
        setLoadError(true);
        setDefects([]);
      } else {
        setDefects(defectsRes.data as Defect[]);
      }
      setCriteria((criteriaRes.data ?? []) as SlaCriteria[]);
      setOfficers((officersRes.data ?? []) as Officer[]);
      setLoading(false);
    };
    fetch();
  }, []);

  // ── Chart 1: Defects per month (rolling window, selectable) ───────────────
  const monthlyData = Array.from({ length: months }, (_, i) => {
    const monthStart = startOfMonth(subMonths(new Date(), months - 1 - i));
    const label = format(monthStart, "MMM yy");
    const count = defects.filter(d =>
      format(startOfMonth(new Date(d.created_at)), "MMM yy") === label
    ).length;
    return { month: label, defects: count };
  });

  // ── Chart 2: Defects by category (donut) ────────────────────────────────────
  const categoryMap: Record<string, number> = {};
  defects.forEach(d => { categoryMap[d.category] = (categoryMap[d.category] ?? 0) + 1; });
  const categoryData = Object.entries(categoryMap).map(([name, value]) => ({ name, value }));

  // ── Chart 3: Defects by zone (horizontal bar) ────────────────────────────────
  // Zone ids ride along with the names so bars and SHR cards can link
  // straight to the filtered tracker.
  const zoneIdByName = new Map<string, string>();
  defects.forEach((d) => {
    const zoneName = Array.isArray(d.campus_zones)
      ? d.campus_zones[0]?.name
      : (d.campus_zones as { name: string } | null)?.name;
    if (zoneName && d.campus_zone_id) zoneIdByName.set(zoneName, d.campus_zone_id);
  });
  const zoneMap: Record<string, number> = {};
  defects.forEach(d => {
    const zoneName = Array.isArray(d.campus_zones)
      ? d.campus_zones[0]?.name
      : (d.campus_zones as { name: string } | null)?.name;
    if (zoneName) zoneMap[zoneName] = (zoneMap[zoneName] ?? 0) + 1;
  });
  const zoneBarData = Object.entries(zoneMap)
    .map(([zone, count]) => ({ zone, defects: count, zoneId: zoneIdByName.get(zone) }))
    .sort((a, b) => b.defects - a.defects);

  // ── Chart 4: Severity distribution per month ────────────────────────────────
  const severityMonthly = monthlyData.map(({ month }) => {
    const monthDefects = defects.filter(d =>
      format(startOfMonth(new Date(d.created_at)), "MMM yy") === month
    );
    const entry: Record<string, string | number> = { month };
    [1, 2, 3, 4, 5].forEach(s => {
      entry[`Sev${s}`] = monthDefects.filter(d => d.severity === s).length;
    });
    return entry;
  });

  // ── Chart 5: Structural Health Rating per zone ──────────────────────────────
  const zoneScores: Record<string, { score: number; factor: number; count: number }> = {};
  defects.forEach(d => {
    const zoneArr = Array.isArray(d.campus_zones) ? d.campus_zones[0] : d.campus_zones as { name: string; zone_area_factor: number } | null;
    if (!zoneArr) return;
    const key = zoneArr.name;
    if (!zoneScores[key]) zoneScores[key] = { score: 0, factor: zoneArr.zone_area_factor ?? 1, count: 0 };
    zoneScores[key].score += SEVERITY_WEIGHTS[d.severity] ?? 1;
    zoneScores[key].count += 1;
  });
  const shrData = Object.entries(zoneScores).map(([zone, { score, factor, count }]) => ({
    zone,
    zoneId: zoneIdByName.get(zone),
    shr: Math.max(0, Math.round(100 - (score / factor))),
    count,
  })).sort((a, b) => b.shr - a.shr);

  // ── SLA: overdue defects ────────────────────────────────────────────────────
  // A defect is overdue when it is not resolved and created_at + the
  // severity target (severity_criteria.target_resolution_days) has passed.
  const now = new Date();
  const overdueList = defects
    .filter((d) => isOverdue(d, criteria, now))
    .sort((a, b) => daysOverdue(b, criteria, now) - daysOverdue(a, criteria, now));
  const overdueCount = overdueList.length;

  // ── Resolution time ─────────────────────────────────────────────────────────
  const resolvedDefects = defects.filter((d) => d.status === "resolved");
  const resolvedTimes = resolvedDefects
    .map((d) => resolutionDays(d.created_at, d.resolved_at))
    .filter((v): v is number => v !== null);
  const avgResolution = average(resolvedTimes);
  const withinSla = resolvedDefects.filter((d) => {
    const days = resolutionDays(d.created_at, d.resolved_at);
    if (days === null) return false;
    return days <= targetDaysFor(d.severity, criteria);
  }).length;
  const resolutionBySeverity = [1, 2, 3, 4, 5].map((sev) => {
    const sevResolved = resolvedDefects.filter((d) => d.severity === sev);
    const sevTimes = sevResolved
      .map((d) => resolutionDays(d.created_at, d.resolved_at))
      .filter((v): v is number => v !== null);
    return {
      severity: sev,
      label: `Level ${sev} (${severityLabel(sev)})`,
      resolved: sevResolved.length,
      avgDays: formatDurationDays(average(sevTimes)),
    };
  });
  const slaTargets = [1, 2, 3, 4, 5].map((sev) => ({
    severity: sev,
    label: `Level ${sev} (${severityLabel(sev)})`,
    targetDays: targetDaysFor(sev, criteria),
    open: defects.filter((d) => d.severity === sev && d.status !== "resolved").length,
    overdue: defects.filter((d) => d.severity === sev && isOverdue(d, criteria, now)).length,
  }));

  // ── Workload by officer ─────────────────────────────────────────────────────
  const officerNames = new Map(officers.map((o) => [o.id, o.full_name ?? "Unknown"]));
  const workloadMap = new Map<string, { name: string; open: number; overdue: number; resolved: number }>();
  for (const d of defects) {
    const key = d.assigned_to ?? "unassigned";
    const name = d.assigned_to ? officerNames.get(d.assigned_to) ?? "Unknown" : "Unassigned";
    const entry = workloadMap.get(key) ?? { name, open: 0, overdue: 0, resolved: 0 };
    if (d.status === "resolved") {
      entry.resolved += 1;
    } else {
      entry.open += 1;
      if (isOverdue(d, criteria, now)) entry.overdue += 1;
    }
    workloadMap.set(key, entry);
  }
  const workload = [...workloadMap.values()].sort((a, b) => b.open - a.open || b.overdue - a.overdue);

  // ── Summary Stats ─────────────────────────────────────────────────────────────
  const total = defects.length;
  const resolved = resolvedDefects.length;
  const critical = defects.filter(d => d.severity >= 4).length;
  // Same definition as the dashboard home: assessed + escalated.
  const assessed = defects.filter(d => d.status === "assessed" || d.status === "escalated").length;

  if (loading) {
    return (
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-10 space-y-10 animate-in fade-in duration-500">
        <div className="border-b border-borderDark pb-6">
          <div className="skeleton-shimmer h-8 w-64 rounded" />
          <div className="skeleton-shimmer mt-2 h-4 w-96 max-w-full rounded" />
        </div>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="rounded-xl border border-borderDark bg-bg2 p-5">
              <div className="skeleton-shimmer h-8 w-16 rounded" />
              <div className="skeleton-shimmer mt-2 h-3 w-24 rounded" />
            </div>
          ))}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 rounded-xl border border-borderDark bg-bg2 p-6">
            <div className="skeleton-shimmer h-64 w-full rounded" />
          </div>
          <div className="rounded-xl border border-borderDark bg-bg2 p-6">
            <div className="skeleton-shimmer h-64 w-full rounded" />
          </div>
        </div>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-10 animate-in fade-in duration-500">
        <div className="rounded-xl border border-danger/40 bg-danger/10 p-8 text-center">
          <h1 className="text-xl font-bold text-textDefault">Could not load analytics</h1>
          <p className="mt-2 text-sm text-text2">The defect data failed to load. Check your connection and try again.</p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="mt-4 inline-flex items-center gap-2 rounded-lg border border-primary bg-primary/10 px-4 py-2 text-sm font-semibold text-primary hover:bg-primary/15"
          >
            <Loader2 size={16} /> Try again
          </button>
        </div>
      </div>
    );
  }

  const StatCard = ({ icon: Icon, label, value, color, href }: { icon: React.ElementType; label: string; value: number | string; color: string; href?: string }) => {
    const inner = (
      <>
        <div className={`w-11 h-11 sm:w-12 sm:h-12 shrink-0 rounded-xl flex items-center justify-center ${color}`}>
          <Icon size={22} />
        </div>
        <div className="min-w-0">
          <div className="text-2xl sm:text-3xl font-bold text-textDefault leading-tight truncate">{value}</div>
          <div className="text-[11px] text-text3 font-mono uppercase tracking-wider mt-1">{label}</div>
        </div>
      </>
    );
    const classes = "bg-bg2 border border-borderDark rounded-xl p-4 sm:p-5 flex items-center gap-3 sm:gap-4 transition-colors hover:border-primary/50 h-full";
    return href ? (
      <Link href={href} className={classes} title="Open the matching defects">
        {inner}
      </Link>
    ) : (
      <div className={classes}>{inner}</div>
    );
  };

  // Cards that hold charts/tables: min-w-0 keeps ResponsiveContainer and
  // tables from forcing the grid wider than the screen on phones.
  const ChartCard = ({ title, subtitle, children }: { title: string; subtitle?: string; children: React.ReactNode }) => (
    <div className="bg-bg2 border border-borderDark rounded-xl p-4 sm:p-6 min-w-0">
      <div className="mb-5 sm:mb-6">
        <h3 className="font-bold text-textDefault text-base flex items-center gap-2">
          <span className="h-2 w-2 shrink-0 rounded-full bg-primary" aria-hidden />
          {title}
        </h3>
        {subtitle && <p className="text-text3 text-xs mt-1 pl-4">{subtitle}</p>}
      </div>
      {children}
    </div>
  );

  const exportChip =
    "inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-borderDark bg-surfaceStrong px-3 py-1.5 text-xs font-semibold text-textDefault hover:border-primary";
  const today = new Date().toISOString().slice(0, 10);

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 sm:py-10 space-y-6 sm:space-y-10 animate-in fade-in duration-500">

      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-borderDark pb-6">
        <div>
          <h1 className="text-2xl md:text-3xl font-bold text-textDefault flex items-center gap-3">
            <BarChart2 className="text-primary" /> Analytics Dashboard
          </h1>
          <p className="text-text2 mt-1 text-sm">
            Structural health intelligence — FUTA campus infrastructure at a glance.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-2 text-xs font-semibold text-text3">
            Period
            <select
              value={months}
              onChange={(e) => updateUrlFilters({ months: e.target.value })}
              aria-label="Analytics period in months"
              className="rounded-lg border border-borderDark bg-bg px-2 py-1.5 text-sm text-textDefault focus:border-primary focus:outline-none"
            >
              <option value={3}>Last 3 months</option>
              <option value={6}>Last 6 months</option>
              <option value={12}>Last 12 months</option>
            </select>
          </label>
          {/* Exports are owner/admin-only at the API (401/403 for anyone
              else), so visitors never see buttons that would just fail. */}
          {isMember && (
            <>
              <a href="/api/analytics/export" className={exportChip} title="Download the analytics summary as a CSV">
                Analytics CSV
              </a>
              {/* A file download, not page navigation — <a> is correct here. */}
              {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
              <a href="/api/defects/export" className={exportChip} title="Download every defect as a CSV">
                Defects CSV
              </a>
              <PDFDownloadLink
                document={
                  <AnalyticsDocument
                    generatedDate={format(new Date(), "MMM d, yyyy")}
                    total={total}
                    resolved={resolved}
                    open={total - resolved}
                    overdue={overdueCount}
                    avgResolution={formatDurationDays(avgResolution)}
                    withinSla={`${withinSla} of ${resolved}`}
                    slaTargets={slaTargets}
                    resolutionBySeverity={resolutionBySeverity}
                    workload={workload.map((w) => ({ label: w.name, open: w.open, overdue: w.overdue, resolved: w.resolved }))}
                    overdueList={overdueList.map((d) => ({
                      id: d.id,
                      title: d.title,
                      severity: d.severity,
                      dueDate: formatDateShort(defectDueDate(d.created_at, targetDaysFor(d.severity, criteria)).toISOString()),
                      daysOverdue: daysOverdue(d, criteria, now),
                    }))}
                  />
                }
                fileName={`IMAT_Analytics_${today}.pdf`}
                className={exportChip}
              >
                {({ loading: pdfLoading }) => (
                  <span className="inline-flex items-center gap-1.5">
                    <Download size={13} /> {pdfLoading ? "Preparing PDF…" : "PDF"}
                  </span>
                )}
              </PDFDownloadLink>
            </>
          )}
          <div className="text-xs font-mono text-text3 bg-bg border border-borderDark rounded px-3 py-1.5 shrink-0">
            {total} total defects
          </div>
        </div>
      </div>

      {/* Summary Stats — members open the matching dashboard list;
          visitors land on the public tracker with the same filter
          applied (the tracker supports ?status=under_assessment and
          ?status=resolved; there is no public severity filter, so
          Critical stays on the plain tracker). */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard icon={Activity} label="Total Logged" value={total} color="bg-primary/10 text-primary" href={isMember ? "/dashboard/defects" : "/issues"} />
        <StatCard icon={AlertTriangle} label="Critical / Emergency" value={critical} color="bg-danger/10 text-danger" href={isMember ? "/dashboard/defects?minSeverity=4" : "/issues"} />
        <StatCard icon={TrendingUp} label="Under Assessment" value={assessed} color="bg-warning/10 text-warning" href={isMember ? "/dashboard/defects?status=assessed" : "/issues?status=under_assessment"} />
        <StatCard icon={CheckCircle} label="Resolved" value={resolved} color="bg-success/10 text-success" href={isMember ? "/dashboard/defects?status=resolved" : "/issues?status=resolved"} />
      </div>

      {/* SLA Stats — the third card spans the full row on phones so the
          2-column grid never leaves a gap. */}
      <div className="grid grid-cols-2 lg:grid-cols-3 gap-4">
        <StatCard icon={Clock} label="Overdue (past SLA)" value={overdueCount} color="bg-danger/10 text-danger" href={isMember ? "/dashboard/defects?overdue=1" : "/issues"} />
        <StatCard icon={Timer} label="Avg resolution time" value={formatDurationDays(avgResolution)} color="bg-primary/10 text-primary" />
        <div className="col-span-2 lg:col-span-1">
          <StatCard icon={ShieldCheck} label="Resolved within SLA" value={`${withinSla} of ${resolved}`} color="bg-success/10 text-success" />
        </div>
      </div>

      {/* Row 1: Line chart + Donut */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 min-w-0">
          <ChartCard title="Defects Reported per Month" subtitle={`${months}-month rolling window`}>
            <ResponsiveContainer width="100%" height={isNarrow ? 240 : 280}>
              <AreaChart data={monthlyData} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
                <defs>
                  <linearGradient id="defectsArea" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor={palette.teal} stopOpacity={0.28} />
                    <stop offset="100%" stopColor={palette.teal} stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} vertical={false} />
                <XAxis dataKey="month" tick={{ fill: axisTick, fontSize: 11 }} tickLine={false} axisLine={{ stroke: gridStroke }} />
                <YAxis
                  tick={{ fill: axisTick, fontSize: 11 }}
                  tickLine={false}
                  axisLine={false}
                  allowDecimals={false}
                  domain={[0, (dataMax: number) => Math.max(dataMax + 2, 3)]}
                />
                <Tooltip contentStyle={tooltipStyle} labelStyle={{ color: labelText }} />
                <Area
                  type="monotone"
                  dataKey="defects"
                  stroke={palette.teal}
                  strokeWidth={2.5}
                  fill="url(#defectsArea)"
                  dot={{ fill: palette.teal, r: 3.5, strokeWidth: 0 }}
                  activeDot={{ r: 5, fill: palette.teal, stroke: labelText, strokeWidth: 1 }}
                />
              </AreaChart>
            </ResponsiveContainer>
          </ChartCard>
        </div>

        <ChartCard title="Defects by Category" subtitle="Distribution breakdown">
          {categoryData.length === 0 ? (
            <div className="h-[240px] flex items-center justify-center text-text3 font-mono text-sm">No data yet</div>
          ) : (
            <div className="relative">
              <ResponsiveContainer width="100%" height={isNarrow ? 260 : 280}>
                <PieChart>
                  <Pie
                    data={categoryData}
                    cx="50%"
                    cy="45%"
                    innerRadius={60}
                    outerRadius={95}
                    paddingAngle={3}
                    dataKey="value"
                  >
                    {categoryData.map((entry, i) => (
                      <Cell key={i} fill={palette.category[entry.name] ?? UNKNOWN_CATEGORY_COLOR} />
                    ))}
                  </Pie>
                  <Tooltip
                    contentStyle={tooltipStyle}
                    formatter={(value) => [`${value} (${total > 0 ? Math.round((Number(value) / total) * 100) : 0}%)`, "Defects"]}
                  />
                  <Legend
                    wrapperStyle={{ paddingTop: 12 }}
                    formatter={(v, entry) => {
                      const value = Number((entry as { payload?: { value?: number } }).payload?.value ?? 0);
                      const pct = total > 0 ? Math.round((value / total) * 100) : 0;
                      return (
                        <span style={{ color: labelText, fontSize: 12, textTransform: "capitalize" }}>
                          {v} — {value} ({pct}%)
                        </span>
                      );
                    }}
                  />
                </PieChart>
              </ResponsiveContainer>
              {/* Total in the donut hole — the legend already carries each
                  slice's count, so no labels sit on the slices themselves
                  (white text was unreadable on the light amber slices). */}
              <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center" style={{ paddingBottom: 32 }}>
                <span className="text-2xl font-bold text-textDefault leading-none">{total}</span>
                <span className="text-[11px] font-mono uppercase tracking-wider text-text3 mt-1">defects</span>
              </div>
            </div>
          )}
        </ChartCard>
      </div>

      {/* Row 2: Zone bar + Severity stacked */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <ChartCard title="Defects by Campus Zone" subtitle="Horizontal distribution — worst zones on top">
          {zoneBarData.length === 0 ? (
            <div className="h-[260px] flex items-center justify-center text-text3 font-mono text-sm">No zone data yet</div>
          ) : (
            <ResponsiveContainer width="100%" height={Math.max(240, zoneBarData.length * 34 + 40)}>
              <BarChart data={zoneBarData} layout="vertical" margin={{ left: 0, right: 40, top: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} horizontal={false} />
                <XAxis
                  type="number"
                  tick={{ fill: axisTick, fontSize: 11 }}
                  tickLine={false}
                  axisLine={false}
                  allowDecimals={false}
                  domain={[0, (dataMax: number) => Math.max(dataMax, 3)]}
                />
                <YAxis
                  dataKey="zone"
                  type="category"
                  tick={{ fill: labelText, fontSize: 11 }}
                  tickLine={false}
                  axisLine={false}
                  width={isNarrow ? 96 : 150}
                  tickFormatter={(v: string) => {
                    const max = isNarrow ? 13 : 22;
                    return v.length > max ? `${v.slice(0, max)}…` : v;
                  }}
                />
                <Tooltip contentStyle={tooltipStyle} labelStyle={{ color: labelText }} />
                <Bar
                  dataKey="defects"
                  fill={palette.teal}
                  radius={[0, 4, 4, 0]}
                  cursor="pointer"
                  onClick={(entry) => {
                    const zone = (entry as unknown as { zone?: string; zoneId?: string }).zone;
                    const zoneId = (entry as unknown as { zoneId?: string }).zoneId;
                    if (!zone) return;
                    // Visitors land on the tracker filtered to that zone;
                    // members get the dashboard list searched by zone name.
                    router.push(
                      isMember
                        ? `/dashboard/defects?search=${encodeURIComponent(zone)}`
                        : zoneId
                          ? `/issues?zone=${zoneId}`
                          : "/issues",
                    );
                  }}
                >
                  <LabelList dataKey="defects" position="right" fill={labelText} fontSize={12} fontWeight={700} />
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          )}
        </ChartCard>

        <ChartCard title="Severity Trend by Month" subtitle="Stacked — is campus getting better?">
          <ResponsiveContainer width="100%" height={isNarrow ? 240 : 260}>
            <BarChart data={severityMonthly} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} vertical={false} />
              <XAxis dataKey="month" tick={{ fill: axisTick, fontSize: 11 }} tickLine={false} axisLine={{ stroke: gridStroke }} />
              <YAxis tick={{ fill: axisTick, fontSize: 11 }} tickLine={false} axisLine={false} allowDecimals={false} />
              <Tooltip contentStyle={tooltipStyle} labelStyle={{ color: labelText }} />
              <Legend
                wrapperStyle={{ paddingTop: 12 }}
                formatter={(v) => <span style={{ color: axisTick, fontSize: 11 }}>{v}</span>}
              />
              {[1, 2, 3, 4, 5].map((s, i) => (
                <Bar
                  key={s}
                  dataKey={`Sev${s}`}
                  name={severityFilterLabel(s)}
                  stackId="a"
                  fill={palette.severity[i]}
                  radius={s === 5 ? [4, 4, 0, 0] : [0, 0, 0, 0]}
                />
              ))}
            </BarChart>
          </ResponsiveContainer>
        </ChartCard>
      </div>

      {/* Row 3: SHR score per zone */}
      <ChartCard
        title="Structural Health Rating (SHR) per Zone"
        subtitle="Score: 100 = pristine, 0 = critical. Calculated from severity load vs zone area factor."
      >
        {shrData.length === 0 ? (
          <div className="h-[200px] flex items-center justify-center text-text3 font-mono text-sm">
            No zone data yet — submit defects to populate this chart.
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mt-2">
            {shrData.map(({ zone, zoneId, shr, count }) => {
              const color = shr >= 75 ? palette.green : shr >= 50 ? palette.amber : shr >= 25 ? palette.orange : palette.red;
              // Each zone card is a link: visitors get the tracker
              // filtered to the zone, members the dashboard search.
              const href = isMember
                ? `/dashboard/defects?search=${encodeURIComponent(zone)}`
                : zoneId
                  ? `/issues?zone=${zoneId}`
                  : "/issues";
              return (
                <Link
                  key={zone}
                  href={href}
                  className="block bg-bg border border-borderDark rounded-lg p-4 text-center transition-colors hover:border-primary"
                  title={`See ${zone}'s defects`}
                >
                  <div className="text-xs font-mono text-text3 uppercase tracking-wider mb-3 flex items-center justify-center gap-1 text-center break-words">
                    <MapPin size={11} className="shrink-0" /> {zone}
                  </div>
                  <div
                    className="text-4xl font-bold mb-1"
                    style={{ color }}
                  >
                    {shr}
                  </div>
                  <div className="text-xs text-text3">/ 100 · {count} defect{count === 1 ? "" : "s"}</div>
                  <div className="mt-3 h-2 bg-borderDark rounded-full overflow-hidden">
                    <div
                      className="h-full rounded-full transition-all duration-700"
                      style={{ width: `${shr}%`, backgroundColor: color }}
                    />
                  </div>
                  <div className="mt-2 text-[10px] font-mono" style={{ color }}>
                    {shr >= 75 ? "HEALTHY" : shr >= 50 ? "MODERATE" : shr >= 25 ? "DEGRADED" : "CRITICAL"}
                  </div>
                </Link>
              );
            })}
          </div>
        )}
      </ChartCard>

      {/* Row 4: SLA — overdue list + resolution time + targets */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <ChartCard
          title="Overdue Defects"
          subtitle="Not resolved and past the severity target (90 / 60 / 30 / 7 / 1 days for levels 1–5)"
        >
          {/* Capped to ~5 rows: the table scrolls inside its card instead
              of pushing the page down as defects go overdue. */}
          {overdueList.length === 0 ? (
            <div className="h-[200px] flex items-center justify-center text-text3 font-mono text-sm">
              No overdue defects — everything is within its SLA target.
            </div>
          ) : (
            <div className="max-h-[320px] overflow-x-auto overflow-y-auto scrollbar-thin">
              <table className="w-full min-w-[560px] text-left text-sm text-textDefault">
                <thead>
                  <tr className="border-b border-borderDark font-mono text-[10px] uppercase text-text3 tracking-wider">
                    <th className="py-2 pr-2 font-medium">Tracking ID</th>
                    <th className="py-2 pr-2 font-medium">Defect</th>
                    <th className="py-2 pr-2 font-medium">Due</th>
                    <th className="py-2 font-medium text-right">Days overdue</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-borderDark/50">
                  {overdueList.map((d) => (
                    <tr key={d.id} className="hover:bg-bg/50">
                      <td className="py-2 pr-2 font-mono text-xs text-text3">{d.id}</td>
                      <td className="py-2 pr-2">
                        <Link href={isMember ? `/dashboard/defects/${d.id}` : `/issues/${d.id}`} className="font-medium hover:text-primary hover:underline">
                          {d.title}
                        </Link>
                        <div className="text-xs text-text3">{severityLabel(d.severity)} · {STATUS_LABEL[d.status] ?? d.status}</div>
                      </td>
                      <td className="py-2 pr-2 text-xs text-text2">
                        {formatDateShort(defectDueDate(d.created_at, targetDaysFor(d.severity, criteria)).toISOString())}
                      </td>
                      <td className="py-2 text-right">
                        <span className="badge badge-danger">{daysOverdue(d, criteria, now)}d</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </ChartCard>

        <div className="space-y-6">
          <ChartCard title="Average Resolution Time" subtitle="Report to resolved, from the defect timeline">
            <p className="text-sm text-text2">
              Overall: <strong className="text-textDefault">{formatDurationDays(avgResolution)}</strong>
              {" "}across {resolved} resolved defect{resolved === 1 ? "" : "s"}.
            </p>
            <div className="overflow-x-auto mt-4">
              <table className="w-full min-w-[420px] text-left text-sm text-textDefault">
                <thead>
                  <tr className="border-b border-borderDark font-mono text-[10px] uppercase text-text3 tracking-wider">
                    <th className="py-2 pr-2 font-medium">Severity</th>
                    <th className="py-2 pr-2 font-medium">Resolved</th>
                    <th className="py-2 font-medium text-right">Average</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-borderDark/50">
                  {resolutionBySeverity.map((row) => (
                    <tr key={row.severity}>
                      <td className="py-2 pr-2">{row.label}</td>
                      <td className="py-2 pr-2">{row.resolved}</td>
                      <td className="py-2 text-right">{row.avgDays}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </ChartCard>

          <ChartCard title="SLA Targets" subtitle="Target resolution days per severity level">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[420px] text-left text-sm text-textDefault">
                <thead>
                  <tr className="border-b border-borderDark font-mono text-[10px] uppercase text-text3 tracking-wider">
                    <th className="py-2 pr-2 font-medium">Severity</th>
                    <th className="py-2 pr-2 font-medium">Target</th>
                    <th className="py-2 pr-2 font-medium">Open</th>
                    <th className="py-2 font-medium text-right">Overdue</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-borderDark/50">
                  {slaTargets.map((row) => (
                    <tr key={row.severity}>
                      <td className="py-2 pr-2">{row.label}</td>
                      <td className="py-2 pr-2">{row.targetDays} day{row.targetDays === 1 ? "" : "s"}</td>
                      <td className="py-2 pr-2">{row.open}</td>
                      <td className={`py-2 text-right font-semibold ${row.overdue > 0 ? "text-danger" : ""}`}>{row.overdue}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </ChartCard>
        </div>
      </div>

      {/* Row 5: Workload by officer */}
      <ChartCard title="Workload by Officer" subtitle="Open, overdue and resolved counts per assigned officer">
        {workload.length === 0 ? (
          <div className="h-[120px] flex items-center justify-center text-text3 font-mono text-sm">
            No assigned defects yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[480px] text-left text-sm text-textDefault">
              <thead>
                <tr className="border-b border-borderDark font-mono text-[10px] uppercase text-text3 tracking-wider">
                  <th className="py-2 pr-2 font-medium">Officer</th>
                  <th className="py-2 pr-2 font-medium">Open</th>
                  <th className="py-2 pr-2 font-medium">Overdue</th>
                  <th className="py-2 font-medium text-right">Resolved</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-borderDark/50">
                {workload.map((row) => (
                  <tr key={row.name} className="hover:bg-bg/50">
                    <td className="py-2 pr-2 font-medium">{row.name}</td>
                    <td className="py-2 pr-2">{row.open}</td>
                    <td className={`py-2 pr-2 font-semibold ${row.overdue > 0 ? "text-danger" : ""}`}>{row.overdue}</td>
                    <td className="py-2 text-right">{row.resolved}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </ChartCard>

    </div>
  );
}
