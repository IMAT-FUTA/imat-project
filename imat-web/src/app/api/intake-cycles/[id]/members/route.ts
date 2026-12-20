import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { enforceRateLimit } from "@/lib/serverRateLimit";
import { requireCycleManager } from "@/lib/intakeCycles";

// Set a cycle's member roster in one call: the listed members join
// this cycle, and members currently in it who are not listed leave
// it (their cycle is cleared, the member row stays). Owner/admin
// only. The cycle itself is untouched.
const bodySchema = z.object({
  member_ids: z.array(z.string().uuid()).max(1000),
});

const paramsSchema = z.object({
  id: z.string().uuid(),
});

function getClientIp(request: NextRequest): string {
  const forwardedFor = request.headers.get("x-forwarded-for") || "";
  const realIp = request.headers.get("x-real-ip") || "";
  return forwardedFor.split(",")[0]?.trim() || realIp.trim() || "unknown";
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const parsedParams = paramsSchema.safeParse({ id });
  if (!parsedParams.success) {
    return NextResponse.json({ error: "Invalid intake-cycle id." }, { status: 400 });
  }
  const cycleId = parsedParams.data.id;

  const ip = getClientIp(request);
  const rateLimit = await enforceRateLimit(`intake-cycles-members:${ip}`, 20, 60 * 1000);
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

  const parsed = bodySchema.safeParse(input);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid member list." }, { status: 400 });
  }
  // Dedupe: the same member twice must not count twice.
  const memberIds = Array.from(new Set(parsed.data.member_ids));

  const auth = await requireCycleManager();
  if ("error" in auth) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  try {
    const admin = createSupabaseAdminClient();

    const { data: cycle, error: cycleError } = await admin
      .from("intake_cycles")
      .select("id")
      .eq("id", cycleId)
      .single();

    if (cycleError || !cycle) {
      return NextResponse.json({ error: "Intake cycle not found." }, { status: 404 });
    }

    // Every listed id must be a real member row, not an applicant
    // placeholder — applicant rows are not members yet and cannot
    // join a cohort.
    if (memberIds.length > 0) {
      const { data: rows, error: rowsError } = await admin
        .from("users")
        .select("id, role")
        .in("id", memberIds);

      if (rowsError || !rows) {
        return NextResponse.json({ error: "Could not check the members." }, { status: 500 });
      }
      const found = new Map(rows.map((row) => [row.id, row.role]));
      const unknown = memberIds.filter((memberId) => !found.has(memberId));
      if (unknown.length > 0) {
        return NextResponse.json({ error: "One or more members were not found." }, { status: 400 });
      }
      const notMembers = memberIds.filter((memberId) => found.get(memberId) === "applicant");
      if (notMembers.length > 0) {
        return NextResponse.json(
          { error: "Only accepted members can join a cycle." },
          { status: 400 }
        );
      }
    }

    // Join: the listed members move into this cycle (from wherever
    // they were, including no cycle).
    if (memberIds.length > 0) {
      const { error: joinError } = await admin
        .from("users")
        .update({ intake_cycle_id: cycleId })
        .in("id", memberIds);
      if (joinError) {
        console.error("Set cycle members: failed to add members.");
        return NextResponse.json({ error: "Could not update the members." }, { status: 500 });
      }
    }

    // Leave: members currently in this cycle who are not listed go
    // back to no cycle. Their member rows stay untouched otherwise.
    let leaveQuery = admin
      .from("users")
      .update({ intake_cycle_id: null })
      .eq("intake_cycle_id", cycleId);
    if (memberIds.length > 0) {
      leaveQuery = leaveQuery.not("id", "in", `(${memberIds.join(",")})`);
    }
    const { error: leaveError } = await leaveQuery;
    if (leaveError) {
      console.error("Set cycle members: failed to remove members.");
      return NextResponse.json({ error: "Could not update the members." }, { status: 500 });
    }

    const { data: roster, error: rosterError } = await admin
      .from("users")
      .select("id, full_name, role, status, level, intake_cycle_id")
      .eq("intake_cycle_id", cycleId)
      .order("full_name");

    if (rosterError) {
      console.error("Set cycle members: failed to reload the roster.");
      return NextResponse.json({ error: "Could not load the roster." }, { status: 500 });
    }

    return NextResponse.json({ ok: true, members: roster ?? [] });
  } catch {
    console.error("Set cycle members API error.");
    return NextResponse.json({ error: "Unexpected server error." }, { status: 500 });
  }
}
