import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createHash } from "crypto";
import { createSupabaseClient } from "@/lib/supabase/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { enforceRateLimit } from "@/lib/serverRateLimit";
import { isAdminOrOwner } from "@/lib/access";
import { revalidatePublicDefectsFeed } from "@/lib/revalidateFeed";
import { REPORTER_DELETE_WINDOW_MS } from "@/lib/defectDeleteWindow";
import { logActivityEvent } from "@/lib/activity/logEvent";

// Delete a defect (hard delete). Two ways in:
// (a) a signed-in owner/admin — no time limit, for wrong or test reports;
// (b) the visitor who submitted it, holding the delete token issued at
// submit time — only within 10 minutes of the defect's created_at.
// A token is never accepted when the defect has no stored hash (e.g. a
// member-created defect), and the hash column is never returned by any
// GET. Guessing is infeasible: tokens are UUIDs (122 bits) stored only
// as hashes, and the route is rate limited to 10/min per IP.
// Deleting the row cascades its comments, history, follows and
// assessments (DB ON DELETE CASCADE) and unlinks its evidence
// (ON DELETE SET NULL), so no extra cleanup is needed.
const bodySchema = z.object({
  deleteToken: z.string().min(1).max(100).optional(),
});

const WINDOW_MS = 60 * 1000;
const MAX_REQUESTS_PER_WINDOW = 10;

function getClientIp(request: NextRequest): string {
  const forwardedFor = request.headers.get("x-forwarded-for") || "";
  const realIp = request.headers.get("x-real-ip") || "";
  return forwardedFor.split(",")[0]?.trim() || realIp.trim() || "unknown";
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id: defectId } = await params;

  const ip = getClientIp(request);
  const rateLimit = await enforceRateLimit(`defect-delete:${ip}`, MAX_REQUESTS_PER_WINDOW, WINDOW_MS);
  if (!rateLimit.allowed) {
    return NextResponse.json(
      { error: "Too many requests. Please wait and try again." },
      {
        status: 429,
        headers: { "Retry-After": String(rateLimit.retryAfterSeconds) },
      },
    );
  }

  let input: unknown = {};
  try {
    input = await request.json();
  } catch {
    // No body — an owner/admin deleting from the dashboard.
  }
  const parsed = bodySchema.safeParse(input);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid delete request." }, { status: 400 });
  }

  const admin = createSupabaseAdminClient();
  const { data: defect } = await admin
    .from("defects")
    .select("id, title, created_at, delete_token_hash")
    .eq("id", defectId)
    .maybeSingle();
  if (!defect) {
    return NextResponse.json({ error: "Issue not found." }, { status: 404 });
  }

  // Signed-in path: owner/admin only, no time limit.
  let allowed = false;
  let adminActorId: string | null = null;
  try {
    const supabase = await createSupabaseClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (user) {
      const { data: profile } = await supabase
        .from("users")
        .select("role")
        .eq("id", user.id)
        .single();
      if (isAdminOrOwner(profile?.role ?? null)) {
        allowed = true;
        adminActorId = user.id;
      }
    }
  } catch {
    // No session — fall through to the token path.
  }

  // Visitor path: only with the matching token, and only within 10
  // minutes of the defect being created (server clock, never the
  // client's). A matching token after the window gets the time message,
  // not the generic refusal.
  if (!allowed && defect.delete_token_hash) {
    const supplied = parsed.data.deleteToken;
    if (supplied) {
      const suppliedHash = createHash("sha256").update(supplied).digest("hex");
      if (suppliedHash === defect.delete_token_hash) {
        const ageMs = Date.now() - new Date(defect.created_at).getTime();
        if (ageMs >= 0 && ageMs <= REPORTER_DELETE_WINDOW_MS) {
          allowed = true;
        } else {
          return NextResponse.json(
            { error: "This report can only be deleted within 10 minutes of submitting it. Ask an IMAT admin if it needs removing." },
            { status: 403 },
          );
        }
      }
    }
  }

  if (!allowed) {
    return NextResponse.json(
      { error: "You can't delete this report." },
      { status: 403 },
    );
  }

  const { error } = await admin.from("defects").delete().eq("id", defectId);
  if (error) {
    console.error("Defect delete failed.");
    return NextResponse.json({ error: "Failed to delete the report." }, { status: 500 });
  }

  // An admin deleting a defect is a destructive act worth an audit trail.
  if (adminActorId) {
    await logActivityEvent(admin, {
      eventType: "defect_deleted",
      entityType: "defect",
      entityId: defectId,
      title: `Deleted defect ${defectId}: ${defect.title}`,
      actorId: adminActorId,
      details: { title: defect.title },
      isRelevant: true,
    });
  }

  // The deleted defect must drop off the tracker and map right away,
  // not after the feed's 30s cache window.
  revalidatePublicDefectsFeed();

  return NextResponse.json({ ok: true });
}
