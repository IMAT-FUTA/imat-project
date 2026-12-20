import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createSupabaseClient } from "@/lib/supabase/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { isAdminOrOwner } from "@/lib/access";
import { enforceRateLimit } from "@/lib/serverRateLimit";
import { isInPast, otherOpenCycleError } from "@/lib/intakeCycles";

// Edit an intake cycle, or open/close it (is_active). Closing a cycle
// stops nothing retroactively — applications already linked stay linked.
const updateSchema = z
  .object({
    name: z.string().trim().min(1).max(120).optional(),
    open_date: z.string().datetime({ offset: true }).optional(),
    close_date: z.string().datetime({ offset: true }).optional(),
    max_slots: z.number().int().min(1).max(1000).optional(),
    is_active: z.boolean().optional(),
  })
  .refine((value) => Object.keys(value).length > 0, {
    message: "Nothing to update.",
  });

const paramsSchema = z.object({
  id: z.string().uuid(),
});

function getClientIp(request: NextRequest): string {
  const forwardedFor = request.headers.get("x-forwarded-for") || "";
  const realIp = request.headers.get("x-real-ip") || "";
  return forwardedFor.split(",")[0]?.trim() || realIp.trim() || "unknown";
}

export async function PATCH(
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
  const rateLimit = await enforceRateLimit(`intake-cycles-update:${ip}`, 20, 60 * 1000);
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

  const parsed = updateSchema.safeParse(input);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid intake-cycle payload." }, { status: 400 });
  }

  try {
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

    if (!isAdminOrOwner(profile?.role ?? null)) {
      return NextResponse.json(
        { error: "Only owners and admins can manage intake cycles." },
        { status: 403 }
      );
    }

    const admin = createSupabaseAdminClient();

    const { data: existing, error: existingError } = await admin
      .from("intake_cycles")
      .select("id, open_date, close_date, is_active")
      .eq("id", cycleId)
      .single();

    if (existingError || !existing) {
      return NextResponse.json({ error: "Intake cycle not found." }, { status: 404 });
    }

    const nextOpen = parsed.data.open_date ?? existing.open_date;
    const nextClose = parsed.data.close_date ?? existing.close_date;
    if (new Date(nextClose) <= new Date(nextOpen)) {
      return NextResponse.json(
        { error: "The close date must be after the open date." },
        { status: 400 }
      );
    }

    // A date that actually moves cannot move into the past. Dates left
    // alone keep whatever they already are, so editing a live cycle's
    // name or slots never trips on its own dates.
    const openMoved =
      parsed.data.open_date !== undefined &&
      new Date(parsed.data.open_date).getTime() !== new Date(existing.open_date).getTime();
    const closeMoved =
      parsed.data.close_date !== undefined &&
      new Date(parsed.data.close_date).getTime() !== new Date(existing.close_date).getTime();
    if (openMoved && isInPast(parsed.data.open_date as string)) {
      return NextResponse.json(
        { error: "The open date cannot be in the past." },
        { status: 400 }
      );
    }
    if (closeMoved && isInPast(parsed.data.close_date as string)) {
      return NextResponse.json(
        { error: "The close date cannot be in the past." },
        { status: 400 }
      );
    }

    // Reopening is opening a window: only one cycle can be open.
    if (parsed.data.is_active === true && existing.is_active === false) {
      const openError = await otherOpenCycleError(admin, cycleId);
      if (openError) {
        return NextResponse.json({ error: openError }, { status: 400 });
      }
    }

    const { data, error } = await admin
      .from("intake_cycles")
      .update(parsed.data)
      .eq("id", cycleId)
      .select("id, name, open_date, close_date, max_slots, is_active, created_at")
      .single();

    if (error || !data) {
      console.error("Update intake cycle: failed to update.");
      return NextResponse.json({ error: "Could not update the intake cycle." }, { status: 500 });
    }

    return NextResponse.json({ ok: true, cycle: data });
  } catch {
    console.error("Update intake cycle API error.");
    return NextResponse.json({ error: "Unexpected server error." }, { status: 500 });
  }
}
