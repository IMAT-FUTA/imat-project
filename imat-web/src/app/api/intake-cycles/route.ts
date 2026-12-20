import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createSupabaseClient } from "@/lib/supabase/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { isAdminOrOwner } from "@/lib/access";
import { enforceRateLimit } from "@/lib/serverRateLimit";
import { isInPast, otherOpenCycleError } from "@/lib/intakeCycles";

// Intake-cycle management (owner/admin only). The table existed with zero
// UI: cycles can now be opened, closed and tracked. "Open" is the
// is_active flag; the dates describe the window. Slots filled counts
// applications linked to the cycle — the public form attaches the open
// cycle, so counts grow as applications come in. Members belong to a
// cycle too (users.intake_cycle_id), so a cycle is also the cohort for
// send-off and handover.
const createSchema = z.object({
  name: z.string().trim().min(1).max(120),
  open_date: z.string().datetime({ offset: true }),
  close_date: z.string().datetime({ offset: true }),
  max_slots: z.number().int().min(1).max(1000),
});

function getClientIp(request: NextRequest): string {
  const forwardedFor = request.headers.get("x-forwarded-for") || "";
  const realIp = request.headers.get("x-real-ip") || "";
  return forwardedFor.split(",")[0]?.trim() || realIp.trim() || "unknown";
}

async function requireManager() {
  const supabase = await createSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) return { error: "You must be signed in.", status: 401 as const };

  const { data: profile } = await supabase
    .from("users")
    .select("role")
    .eq("id", user.id)
    .single();

  if (!isAdminOrOwner(profile?.role ?? null)) {
    return { error: "Only owners and admins can manage intake cycles.", status: 403 as const };
  }

  return { user };
}

export async function GET() {
  const auth = await requireManager();
  if ("error" in auth) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  try {
    const admin = createSupabaseAdminClient();
    const { data: cycles, error } = await admin
      .from("intake_cycles")
      .select("id, name, open_date, close_date, max_slots, is_active, created_at")
      .order("created_at", { ascending: false });

    if (error) {
      console.error("List intake cycles: failed to load cycles.");
      return NextResponse.json({ error: "Could not load intake cycles." }, { status: 500 });
    }

    // Slots filled per cycle, in one grouped read.
    const { data: counts, error: countsError } = await admin
      .from("applications")
      .select("cycle_id")
      .not("cycle_id", "is", null);

    if (countsError) {
      console.error("List intake cycles: failed to count applications.");
      return NextResponse.json({ error: "Could not load intake cycles." }, { status: 500 });
    }

    const filled = new Map<string, number>();
    for (const row of counts ?? []) {
      const cycleId = (row as { cycle_id: string | null }).cycle_id;
      if (cycleId) filled.set(cycleId, (filled.get(cycleId) ?? 0) + 1);
    }

    // Members per cycle, in one read — the roster lives on the users
    // row (intake_cycle_id), so the page can group without more calls.
    const { data: members, error: membersError } = await admin
      .from("users")
      .select("id, full_name, role, status, level, intake_cycle_id")
      .order("full_name");

    if (membersError) {
      console.error("List intake cycles: failed to load members.");
      return NextResponse.json({ error: "Could not load intake cycles." }, { status: 500 });
    }

    return NextResponse.json({
      cycles: (cycles ?? []).map((cycle) => ({
        ...cycle,
        applications_count: filled.get(cycle.id) ?? 0,
      })),
      members: (members ?? []).map((member) => ({
        id: member.id,
        full_name: member.full_name,
        role: member.role,
        status: member.status,
        level: member.level,
        intake_cycle_id: member.intake_cycle_id,
      })),
    });
  } catch {
    console.error("List intake cycles API error.");
    return NextResponse.json({ error: "Unexpected server error." }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  const ip = getClientIp(request);
  const rateLimit = await enforceRateLimit(`intake-cycles-create:${ip}`, 20, 60 * 1000);
  if (!rateLimit.allowed) {
    return NextResponse.json(
      { error: "Too many requests. Please wait and try again." },
      {
        status: 429,
        headers: { "Retry-After": String(rateLimit.retryAfterSeconds) },
      }
    );
  }

  let input: unknown;
  try {
    input = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }

  const parsed = createSchema.safeParse(input);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid intake-cycle payload." }, { status: 400 });
  }

  if (new Date(parsed.data.close_date) <= new Date(parsed.data.open_date)) {
    return NextResponse.json(
      { error: "The close date must be after the open date." },
      { status: 400 }
    );
  }

  // A cycle window cannot start in the past or end in the past.
  if (isInPast(parsed.data.open_date)) {
    return NextResponse.json(
      { error: "The open date cannot be in the past." },
      { status: 400 }
    );
  }
  if (isInPast(parsed.data.close_date)) {
    return NextResponse.json(
      { error: "The close date cannot be in the past." },
      { status: 400 }
    );
  }

  const auth = await requireManager();
  if ("error" in auth) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  try {
    const admin = createSupabaseAdminClient();

    // One open application window at a time.
    const openError = await otherOpenCycleError(admin);
    if (openError) {
      return NextResponse.json({ error: openError }, { status: 400 });
    }

    const { data, error } = await admin
      .from("intake_cycles")
      .insert({
        name: parsed.data.name,
        open_date: parsed.data.open_date,
        close_date: parsed.data.close_date,
        max_slots: parsed.data.max_slots,
        is_active: true,
        created_by: auth.user.id,
      })
      .select("id, name, open_date, close_date, max_slots, is_active, created_at")
      .single();

    if (error || !data) {
      console.error("Create intake cycle: failed to insert.");
      return NextResponse.json({ error: "Could not create the intake cycle." }, { status: 500 });
    }

    return NextResponse.json({ ok: true, cycle: { ...data, applications_count: 0 } });
  } catch {
    console.error("Create intake cycle API error.");
    return NextResponse.json({ error: "Unexpected server error." }, { status: 500 });
  }
}
