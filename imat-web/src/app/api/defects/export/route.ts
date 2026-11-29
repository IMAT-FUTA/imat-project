import { NextRequest, NextResponse } from "next/server";
import { createSupabaseClient } from "@/lib/supabase/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { isAdminOrOwner } from "@/lib/access";
import { enforceRateLimit } from "@/lib/serverRateLimit";
import { buildCsv, formatDateCsv } from "@/lib/csv";
import {
  daysOverdue,
  defectDueDate,
  isOverdue,
  resolutionDays,
  targetDaysFor,
  type SlaCriteria,
} from "@/lib/sla";
import { severityLabel } from "@/lib/severity";
import { STATUS_LABEL } from "@/lib/defects";

function getClientIp(request: NextRequest): string {
  const forwardedFor = request.headers.get("x-forwarded-for") || "";
  const realIp = request.headers.get("x-real-ip") || "";
  return forwardedFor.split(",")[0]?.trim() || realIp.trim() || "unknown";
}

// Download every defect as a CSV. Owner/admin ONLY — the file holds
// reporter names and officer assignments in bulk. Any other signed-in
// member gets 403. Rows are sorted by reported date, newest first.
// Includes the SLA columns: due date, overdue flag, days overdue,
// resolved date and resolution time in days.
export async function GET(request: NextRequest) {
  const ip = getClientIp(request);
  const rateLimit = await enforceRateLimit(`defects-export:${ip}`, 10, 60 * 1000);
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
      { error: "Only the owner and admins can download defects." },
      { status: 403 }
    );
  }

  const admin = createSupabaseAdminClient();
  const [{ data: defects, error: defectsError }, { data: criteria }] = await Promise.all([
    admin
      .from("defects")
      .select(
        "id, title, category, defect_type, severity, status, created_at, resolved_at, reporter_name, campus_zones(name), assignee:users!defects_assigned_to_fkey(full_name), reporter:users!defects_reported_by_fkey(full_name)"
      )
      .order("created_at", { ascending: false }),
    admin.from("severity_criteria").select("severity_level, target_resolution_days"),
  ]);

  if (defectsError) {
    console.error("Export defects API error.");
    return NextResponse.json(
      { error: "Could not export defects." },
      { status: 500 }
    );
  }

  const slaCriteria = (criteria ?? []) as SlaCriteria[];
  const now = new Date();

  const headers = [
    "Tracking ID",
    "Title",
    "Category",
    "Defect type",
    "Severity",
    "Severity label",
    "Status",
    "Zone",
    "Assigned officer",
    "Reporter",
    "Reported date",
    "Due date",
    "Overdue",
    "Days overdue",
    "Resolved date",
    "Resolution days",
  ];

  type DefectRow = {
    id: string;
    title: string;
    category: string;
    defect_type: string;
    severity: number;
    status: string;
    created_at: string;
    resolved_at: string | null;
    reporter_name: string | null;
    campus_zones: { name: string } | { name: string }[] | null;
    assignee: { full_name: string } | null;
    reporter: { full_name: string } | null;
  };

  const rows = ((defects ?? []) as unknown as DefectRow[]).map((d) => {
    const zone = Array.isArray(d.campus_zones) ? d.campus_zones[0]?.name : d.campus_zones?.name;
    const targetDays = targetDaysFor(d.severity, slaCriteria);
    const due = defectDueDate(d.created_at, targetDays);
    const overdue = isOverdue(d, slaCriteria, now);
    const resDays = resolutionDays(d.created_at, d.resolved_at);
    return [
      d.id,
      d.title,
      d.category,
      d.defect_type,
      d.severity,
      severityLabel(d.severity),
      STATUS_LABEL[d.status] ?? d.status,
      zone ?? "Unmapped",
      d.assignee?.full_name ?? "Unassigned",
      d.reporter_name ?? d.reporter?.full_name ?? "",
      formatDateCsv(d.created_at),
      formatDateCsv(due.toISOString()),
      overdue ? "Yes" : "No",
      overdue ? daysOverdue(d, slaCriteria, now) : "",
      formatDateCsv(d.resolved_at),
      resDays === null ? "" : Math.round(resDays * 10) / 10,
    ];
  });

  const csv = buildCsv(headers, rows);
  const today = new Date().toISOString().slice(0, 10);

  return new NextResponse(csv, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="imat-defects-${today}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
