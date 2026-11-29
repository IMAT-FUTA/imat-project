import { NextRequest, NextResponse } from "next/server";
import { createSupabaseClient } from "@/lib/supabase/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { isAdminOrOwner } from "@/lib/access";
import { enforceRateLimit } from "@/lib/serverRateLimit";
import { csvField, formatDateCsv } from "@/lib/csv";
import {
  average,
  daysOverdue,
  defectDueDate,
  isOverdue,
  resolutionDays,
  targetDaysFor,
  type SlaCriteria,
} from "@/lib/sla";
import { severityLabel } from "@/lib/severity";

function getClientIp(request: NextRequest): string {
  const forwardedFor = request.headers.get("x-forwarded-for") || "";
  const realIp = request.headers.get("x-real-ip") || "";
  return forwardedFor.split(",")[0]?.trim() || realIp.trim() || "unknown";
}

type ExportDefect = {
  id: string;
  title: string;
  category: string;
  severity: number;
  status: string;
  created_at: string;
  resolved_at: string | null;
  assigned_to: string | null;
  assignee: { full_name: string } | null;
};

// Download the analytics summary as a CSV: totals, SLA targets and
// overdue counts, average resolution time overall and by severity,
// per-officer workload, and the full overdue list. Owner/admin ONLY —
// the file holds officer workload and reporter data in bulk. Any other
// signed-in member gets 403.
export async function GET(request: NextRequest) {
  const ip = getClientIp(request);
  const rateLimit = await enforceRateLimit(`analytics-export:${ip}`, 10, 60 * 1000);
  if (!rateLimit.allowed) {
    return NextResponse.json(
      { error: "Too many requests. Please wait and try again." },
      {
        status: 429,
        headers: { "Retry-After": String(rateLimit.retryAfterSeconds) },
      }
    );
  }

  const supabase = await createSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "You must be signed in." }, { status: 401 });
  }

  const { data: profile } = await supabase
    .from("users")
    .select("role")
    .eq("id", user.id)
    .single();
  const callerRole = profile?.role ?? null;

  if (!isAdminOrOwner(callerRole)) {
    return NextResponse.json(
      { error: "Only the owner and admins can download analytics." },
      { status: 403 }
    );
  }

  const admin = createSupabaseAdminClient();
  const [{ data: defects, error: defectsError }, { data: criteria }] = await Promise.all([
    admin
      .from("defects")
      .select(
        "id, title, category, severity, status, created_at, resolved_at, assigned_to, assignee:users!defects_assigned_to_fkey(full_name)"
      )
      .order("created_at", { ascending: false }),
    admin.from("severity_criteria").select("severity_level, target_resolution_days"),
  ]);

  if (defectsError) {
    console.error("Export analytics API error.");
    return NextResponse.json(
      { error: "Could not export analytics." },
      { status: 500 }
    );
  }

  const slaCriteria = (criteria ?? []) as SlaCriteria[];
  const rows = (defects ?? []) as unknown as ExportDefect[];
  const now = new Date();

  const total = rows.length;
  const resolvedRows = rows.filter((d) => d.status === "resolved");
  const openRows = rows.filter((d) => d.status !== "resolved");
  const overdueRows = rows.filter((d) => isOverdue(d, slaCriteria, now));
  const resolvedTimes = resolvedRows
    .map((d) => resolutionDays(d.created_at, d.resolved_at))
    .filter((v): v is number => v !== null);
  const avgResolution = average(resolvedTimes);
  const withinSla = resolvedRows.filter((d) => {
    const days = resolutionDays(d.created_at, d.resolved_at);
    if (days === null) return false;
    return days <= targetDaysFor(d.severity, slaCriteria);
  }).length;

  const line = (fields: Array<string | number | null | undefined>) =>
    fields.map(csvField).join(",");

  const blocks: string[] = [];
  const today = new Date().toISOString().slice(0, 10);
  blocks.push(line([`IMAT Analytics Summary — ${today}`]));
  blocks.push("");
  blocks.push(line(["Summary", "Metric", "Value"]));
  blocks.push(line(["Summary", "Total defects", total]));
  blocks.push(line(["Summary", "Resolved", resolvedRows.length]));
  blocks.push(line(["Summary", "Open", openRows.length]));
  blocks.push(
    line([
      "Summary",
      "Under assessment",
      rows.filter((d) => d.status === "assessed" || d.status === "escalated").length,
    ])
  );
  blocks.push(line(["Summary", "Critical / Emergency (severity 4-5)", rows.filter((d) => d.severity >= 4).length]));
  blocks.push(line(["Summary", "Overdue", overdueRows.length]));
  blocks.push(
    line([
      "Summary",
      "Average resolution time (days)",
      avgResolution === null ? "" : Math.round(avgResolution * 10) / 10,
    ])
  );
  blocks.push(
    line([
      "Summary",
      "Resolved within SLA",
      `${withinSla} of ${resolvedRows.length}`,
    ])
  );

  blocks.push("");
  blocks.push(line(["Resolution time by severity", "Severity", "Resolved", "Average days"]));
  for (let sev = 1; sev <= 5; sev++) {
    const sevTimes = resolvedRows
      .filter((d) => d.severity === sev)
      .map((d) => resolutionDays(d.created_at, d.resolved_at))
      .filter((v): v is number => v !== null);
    const avg = average(sevTimes);
    blocks.push(
      line([
        "Resolution time by severity",
        `Level ${sev} (${severityLabel(sev)})`,
        resolvedRows.filter((d) => d.severity === sev).length,
        avg === null ? "" : Math.round(avg * 10) / 10,
      ])
    );
  }

  blocks.push("");
  blocks.push(line(["SLA targets", "Severity", "Target days", "Open", "Overdue"]));
  for (let sev = 1; sev <= 5; sev++) {
    blocks.push(
      line([
        "SLA targets",
        `Level ${sev} (${severityLabel(sev)})`,
        targetDaysFor(sev, slaCriteria),
        rows.filter((d) => d.severity === sev && d.status !== "resolved").length,
        rows.filter((d) => d.severity === sev && isOverdue(d, slaCriteria, now)).length,
      ])
    );
  }

  blocks.push("");
  blocks.push(line(["Workload by officer", "Officer", "Open", "Overdue", "Resolved"]));
  const workload = new Map<string, { name: string; open: number; overdue: number; resolved: number }>();
  for (const d of rows) {
    const key = d.assigned_to ?? "unassigned";
    const name = d.assignee?.full_name ?? "Unassigned";
    const entry = workload.get(key) ?? { name, open: 0, overdue: 0, resolved: 0 };
    if (d.status === "resolved") entry.resolved += 1;
    else {
      entry.open += 1;
      if (isOverdue(d, slaCriteria, now)) entry.overdue += 1;
    }
    workload.set(key, entry);
  }
  for (const entry of [...workload.values()].sort((a, b) => b.open - a.open)) {
    blocks.push(line(["Workload by officer", entry.name, entry.open, entry.overdue, entry.resolved]));
  }

  blocks.push("");
  blocks.push(
    line(["Overdue defects", "Tracking ID", "Title", "Severity", "Status", "Reported date", "Due date", "Days overdue"])
  );
  for (const d of [...overdueRows].sort(
    (a, b) => daysOverdue(b, slaCriteria, now) - daysOverdue(a, slaCriteria, now)
  )) {
    blocks.push(
      line([
        "Overdue defects",
        d.id,
        d.title,
        `Level ${d.severity} (${severityLabel(d.severity)})`,
        d.status,
        formatDateCsv(d.created_at),
        formatDateCsv(defectDueDate(d.created_at, targetDaysFor(d.severity, slaCriteria)).toISOString()),
        daysOverdue(d, slaCriteria, now),
      ])
    );
  }

  // UTF-8 BOM so Excel opens the file with the right encoding.
  const csv = "\uFEFF" + blocks.join("\r\n");

  return new NextResponse(csv, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="imat-analytics-${today}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
