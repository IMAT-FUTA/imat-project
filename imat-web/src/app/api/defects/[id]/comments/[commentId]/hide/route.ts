import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createSupabaseClient } from "@/lib/supabase/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { enforceRateLimit } from "@/lib/serverRateLimit";
import { isMemberAuthor } from "@/lib/access";
import { revalidatePublicDefectsFeed } from "@/lib/revalidateFeed";

// Hide / unhide a public comment. Any signed-in member (not applicants)
// can hide a comment; hidden comments are invisible to visitors and
// shown to members marked as hidden. The write uses the service-role
// client after the caller's session and role are verified here, so no
// member ever gets a blanket UPDATE policy on the comments table.
const bodySchema = z.object({
  hidden: z.boolean(),
});

const WINDOW_MS = 60 * 1000;
const MAX_REQUESTS_PER_WINDOW = 20;

function getClientIp(request: NextRequest): string {
  const forwardedFor = request.headers.get("x-forwarded-for") || "";
  const realIp = request.headers.get("x-real-ip") || "";
  return forwardedFor.split(",")[0]?.trim() || realIp.trim() || "unknown";
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string; commentId: string }> },
) {
  const { id: defectId, commentId } = await params;

  const ip = getClientIp(request);
  const rateLimit = await enforceRateLimit(`comment-hide:${ip}`, MAX_REQUESTS_PER_WINDOW, WINDOW_MS);
  if (!rateLimit.allowed) {
    return NextResponse.json(
      { error: "Too many requests. Please wait and try again." },
      {
        status: 429,
        headers: { "Retry-After": String(rateLimit.retryAfterSeconds) },
      },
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
    return NextResponse.json({ error: "Invalid hide payload." }, { status: 400 });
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
  if (!isMemberAuthor(profile?.role ?? null)) {
    return NextResponse.json(
      { error: "Only members can hide comments." },
      { status: 403 },
    );
  }

  const admin = createSupabaseAdminClient();
  const { data: comment } = await admin
    .from("defect_comments")
    .select("id, is_public")
    .eq("id", commentId)
    .eq("defect_id", defectId)
    .maybeSingle();
  if (!comment) {
    return NextResponse.json({ error: "Comment not found." }, { status: 404 });
  }
  if (!comment.is_public) {
    // Member-discussion comments are never public; hiding only applies
    // to the public thread.
    return NextResponse.json(
      { error: "Only public comments can be hidden." },
      { status: 400 },
    );
  }

  const { error } = await admin
    .from("defect_comments")
    .update({ is_hidden: parsed.data.hidden })
    .eq("id", commentId);
  if (error) {
    console.error("Comment hide failed.");
    return NextResponse.json({ error: "Failed to update the comment." }, { status: 500 });
  }

  // Hiding/unhiding changes the visible count in the cached feed —
  // purge it so the card count updates right away.
  revalidatePublicDefectsFeed();

  return NextResponse.json({ ok: true, hidden: parsed.data.hidden });
}
