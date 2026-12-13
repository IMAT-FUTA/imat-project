import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createSupabaseClient } from "@/lib/supabase/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { canReviewApplications } from "@/lib/access";
import { enforceRateLimit } from "@/lib/serverRateLimit";

// Delete an application card from the review queue (soft delete).
// Owner/admin only, any status — including still-pending test or
// duplicate applications, so the queue can be kept clean. The row is
// NOT removed: deleted_at is stamped and the card is hidden from the
// list, but the applicant's history stays in the table, so a later
// re-application still shows this application and its outcome. There
// is no RLS DELETE policy on applications, so the update runs through
// the service-role admin client, exactly like the accept/reject routes.
// Removing a card never touches the users table: an accepted applicant
// who already became a member stays a member.
const paramsSchema = z.object({
  id: z.string().uuid(),
});

function getClientIp(request: NextRequest): string {
  const forwardedFor = request.headers.get("x-forwarded-for") || "";
  const realIp = request.headers.get("x-real-ip") || "";
  return forwardedFor.split(",")[0]?.trim() || realIp.trim() || "unknown";
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const parsedParams = paramsSchema.safeParse({ id });
  if (!parsedParams.success) {
    return NextResponse.json({ error: "Invalid application id." }, { status: 400 });
  }
  const applicationId = parsedParams.data.id;

  const ip = getClientIp(request);
  const rateLimit = await enforceRateLimit(`applications-delete:${ip}`, 20, 60 * 1000);
  if (!rateLimit.allowed) {
    return NextResponse.json(
      { error: "Too many requests. Please wait and try again." },
      {
        status: 429,
        headers: { "Retry-After": String(rateLimit.retryAfterSeconds) },
      },
    );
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
    const callerRole = profile?.role ?? null;

    if (!canReviewApplications(callerRole)) {
      return NextResponse.json(
        { error: "You do not have permission to delete applications." },
        { status: 403 },
      );
    }

    const admin = createSupabaseAdminClient();

    const { data: application, error: applicationError } = await admin
      .from("applications")
      .select("id")
      .eq("id", applicationId)
      .is("deleted_at", null)
      .maybeSingle();

    if (applicationError || !application) {
      return NextResponse.json({ error: "Application not found." }, { status: 404 });
    }

    // Soft delete: stamp deleted_at. The row stays so the applicant's
    // history survives a cleared queue.
    const { error: deleteError } = await admin
      .from("applications")
      .update({ deleted_at: new Date().toISOString() })
      .eq("id", applicationId)
      .is("deleted_at", null);

    if (deleteError) {
      console.error("Delete application failed.");
      return NextResponse.json({ error: "Failed to delete the application." }, { status: 500 });
    }

    return NextResponse.json({ ok: true });
  } catch {
    console.error("Delete application API error.");
    return NextResponse.json({ error: "Unexpected server error." }, { status: 500 });
  }
}
