import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createSupabaseClient } from "@/lib/supabase/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { enforceRateLimit } from "@/lib/serverRateLimit";
import { resolveReactor } from "@/lib/commentReactions";

// Thumbs up / down on a public comment. One reaction per reactor per
// comment: tapping the same type again removes it, tapping the other
// type switches to it. Members are keyed by user id, visitors by the
// token they keep in localStorage. Writes go through the service-role
// client; comment_reactions has no public RLS policies.
const bodySchema = z.object({
  type: z.enum(["up", "down"]),
  reactorToken: z.string().trim().min(2).max(100).optional(),
});

const WINDOW_MS = 60 * 1000;
const MAX_REQUESTS_PER_WINDOW = 30;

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
  const rateLimit = await enforceRateLimit(`comment-react:${ip}`, MAX_REQUESTS_PER_WINDOW, WINDOW_MS);
  if (!rateLimit.allowed) {
    return NextResponse.json(
      { error: "Too many reactions. Please wait a little and try again." },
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
    return NextResponse.json({ error: "Invalid reaction." }, { status: 400 });
  }

  const supabase = await createSupabaseClient();
  const { reactorKey, ipHash } = await resolveReactor(
    supabase,
    request,
    parsed.data.reactorToken ?? null,
  );

  const admin = createSupabaseAdminClient();
  const { data: comment } = await admin
    .from("defect_comments")
    .select("id, is_public, is_hidden")
    .eq("id", commentId)
    .eq("defect_id", defectId)
    .maybeSingle();
  if (!comment) {
    return NextResponse.json({ error: "Comment not found." }, { status: 404 });
  }
  if (!comment.is_public || comment.is_hidden) {
    return NextResponse.json(
      { error: "That comment can't be reacted to." },
      { status: 400 },
    );
  }

  const { data: existing } = await admin
    .from("comment_reactions")
    .select("id, reaction")
    .eq("comment_id", commentId)
    .eq("reactor_key", reactorKey)
    .maybeSingle();

  let mine: "up" | "down" | null = null;
  if (!existing) {
    const { error } = await admin.from("comment_reactions").insert({
      comment_id: commentId,
      reactor_key: reactorKey,
      reaction: parsed.data.type,
      ip_hash: ipHash,
    });
    if (error) {
      console.error("Comment reaction insert failed.");
      return NextResponse.json({ error: "Failed to save your reaction." }, { status: 500 });
    }
    mine = parsed.data.type;
  } else if (existing.reaction === parsed.data.type) {
    // Same type again — toggle off.
    const { error } = await admin
      .from("comment_reactions")
      .delete()
      .eq("id", existing.id);
    if (error) {
      console.error("Comment reaction delete failed.");
      return NextResponse.json({ error: "Failed to save your reaction." }, { status: 500 });
    }
    mine = null;
  } else {
    const { error } = await admin
      .from("comment_reactions")
      .update({ reaction: parsed.data.type, ip_hash: ipHash })
      .eq("id", existing.id);
    if (error) {
      console.error("Comment reaction update failed.");
      return NextResponse.json({ error: "Failed to save your reaction." }, { status: 500 });
    }
    mine = parsed.data.type;
  }

  const { data: reactions } = await admin
    .from("comment_reactions")
    .select("reaction")
    .eq("comment_id", commentId);
  const up = (reactions ?? []).filter((r) => r.reaction === "up").length;
  const down = (reactions ?? []).filter((r) => r.reaction === "down").length;

  return NextResponse.json({ ok: true, up, down, mine });
}
