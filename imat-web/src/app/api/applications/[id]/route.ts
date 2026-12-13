import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createSupabaseClient } from "@/lib/supabase/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { canReviewApplications } from "@/lib/access";
import { enforceRateLimit } from "@/lib/serverRateLimit";

// Delete an application (hard delete). Owner/admin only, any status —
// including still-pending test or duplicate applications, so the queue
// can be kept clean. There is no RLS DELETE policy on applications, so
// the delete runs through the service-role admin client, exactly like
// the accept/reject routes. Deleting an application row never touches
// the users table: an accepted applicant who already became a member
// stays a member.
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
      .maybeSingle();

    if (applicationError || !application) {
      return NextResponse.json({ error: "Application not found." }, { status: 404 });
    }

    const { error: deleteError } = await admin
      .from("applications")
      .delete()
      .eq("id", applicationId);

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
