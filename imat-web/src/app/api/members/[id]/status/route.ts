import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createSupabaseClient } from "@/lib/supabase/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { isAdminOrOwner } from "@/lib/access";
import { enforceRateLimit } from "@/lib/serverRateLimit";

// Deactivate / graduate / reactivate a member. Rows are never deleted:
// deactivated members simply cannot sign in and drop out of the
// "Active Members" count (which already counts only status = 'active').
// Graduated members keep their record for the school's history.
const bodySchema = z.object({
  status: z.enum(["active", "inactive", "graduated"]),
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
    return NextResponse.json({ error: "Invalid member id." }, { status: 400 });
  }
  const memberId = parsedParams.data.id;

  const ip = getClientIp(request);
  const rateLimit = await enforceRateLimit(`members-status:${ip}`, 20, 60 * 1000);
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
    return NextResponse.json({ error: "Invalid status payload." }, { status: 400 });
  }
  const { status } = parsed.data;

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
    const callerRole = profile?.role ?? null;

    if (!isAdminOrOwner(callerRole)) {
      return NextResponse.json(
        { error: "Only owners and admins can change a member's status." },
        { status: 403 }
      );
    }

    // Never let someone deactivate or graduate themselves out of the
    // workspace — another owner/admin must do it.
    if (memberId === user.id) {
      return NextResponse.json(
        { error: "You cannot change your own member status." },
        { status: 400 }
      );
    }

    const admin = createSupabaseAdminClient();

    const { data: target, error: targetError } = await admin
      .from("users")
      .select("id, role, status")
      .eq("id", memberId)
      .single();

    if (targetError || !target) {
      return NextResponse.json({ error: "Member not found." }, { status: 404 });
    }

    if (target.status === status) {
      return NextResponse.json({ ok: true, unchanged: true });
    }

    // Last-owner safeguard: never deactivate or graduate the only active
    // owner. (The DB trigger also blocks deactivating the last owner;
    // this check covers graduating too, and gives a clean error.)
    if (
      target.role === "owner" &&
      target.status === "active" &&
      status !== "active"
    ) {
      const { count, error: countError } = await admin
        .from("users")
        .select("id", { count: "exact", head: true })
        .eq("role", "owner")
        .eq("status", "active");

      if (countError) {
        console.error("Change member status: failed to count active owners.");
        return NextResponse.json(
          { error: "Could not verify the owner safeguard." },
          { status: 500 }
        );
      }

      if ((count ?? 0) <= 1) {
        return NextResponse.json(
          { error: "Cannot remove the last active owner." },
          { status: 400 }
        );
      }
    }

    const { error: updateError } = await admin
      .from("users")
      .update({ status })
      .eq("id", memberId);

    if (updateError) {
      // The protect_last_owner DB trigger raises here if the last active
      // owner is being deactivated — surface it plainly.
      if (/last remaining owner/i.test(updateError.message ?? "")) {
        return NextResponse.json(
          { error: "Cannot remove the last active owner." },
          { status: 400 }
        );
      }
      console.error("Change member status: failed to update status.");
      return NextResponse.json(
        { error: "Failed to update the member status." },
        { status: 500 }
      );
    }

    return NextResponse.json({ ok: true });
  } catch {
    console.error("Change member status API error.");
    return NextResponse.json({ error: "Unexpected server error." }, { status: 500 });
  }
}
