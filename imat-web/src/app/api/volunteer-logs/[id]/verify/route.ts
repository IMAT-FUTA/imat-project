import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createSupabaseClient } from "@/lib/supabase/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { isAdminOrOwner } from "@/lib/access";
import { enforceRateLimit } from "@/lib/serverRateLimit";

// Verify / unverify a volunteer log (owner/admin only). Verifying stamps
// who verified it and when; unverifying clears both. The RLS UPDATE
// policy already lets admins write these rows, but the role check here is
// the enforcement point — the browser client must never be the one to
// decide who may verify.
const bodySchema = z.object({
  action: z.enum(["verify", "unverify"]),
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
    return { error: "Only owners and admins can verify volunteer hours.", status: 403 as const };
  }

  return { user };
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireManager();
  if ("error" in auth) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  const rateLimit = await enforceRateLimit(
    `volunteer-verify:${getClientIp(request)}:${auth.user.id}`,
    30,
    60 * 1000
  );
  if (!rateLimit.allowed) {
    return NextResponse.json(
      { error: "Too many requests. Try again shortly." },
      { status: 429, headers: { "Retry-After": String(rateLimit.retryAfterSeconds) } }
    );
  }

  const { id } = await params;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }
  const parsed = bodySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Action must be verify or unverify." }, { status: 400 });
  }

  const admin = createSupabaseAdminClient();
  const patch =
    parsed.data.action === "verify"
      ? { verified_by: auth.user.id, verified_at: new Date().toISOString() }
      : { verified_by: null, verified_at: null };

  const { data, error } = await admin
    .from("volunteer_logs")
    .update(patch)
    .eq("id", id)
    .select("id, verified_by, verified_at")
    .single();

  if (error || !data) {
    console.error("Volunteer verify: update failed.");
    return NextResponse.json({ error: "Could not update that entry." }, { status: 500 });
  }

  return NextResponse.json({ ok: true, log: data });
}
