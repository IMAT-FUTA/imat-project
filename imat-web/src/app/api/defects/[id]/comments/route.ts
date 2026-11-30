import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createHash, randomUUID } from "crypto";
import { createSupabaseClient } from "@/lib/supabase/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { enforceRateLimit } from "@/lib/serverRateLimit";
import { sanitizeMultilineText, sanitizePlainText } from "@/lib/inputSanitizer";
import { containsBlockedWord } from "@/lib/badWords";
import { resolveReactor } from "@/lib/commentReactions";
import { revalidatePublicDefectsFeed } from "@/lib/revalidateFeed";

// Public comments on a defect: anyone can post, no account needed.
// The insert uses the service-role client because visitors have no auth
// session and the defect_comments INSERT policy is member-only. The
// bad-word filter runs server-side before insert; a refused comment gets
// a plain message with no hint of which word tripped it.
//
// Replies: an optional parentId tags the comment being answered. Threads
// stay one level deep — replying to a reply attaches to the top-level
// parent instead. GET serves the public thread with reaction counts and
// the caller's own reaction, so the page needs no extra round trip.
const bodySchema = z.object({
  name: z.string().trim().min(2).max(50),
  body: z.string().trim().min(2).max(1000),
  parentId: z.string().uuid().optional(),
});

const COMMENT_SELECT = "id, author_id, author_name, body, created_at, is_hidden, parent_comment_id";

const WINDOW_MS = 60 * 1000;
const MAX_REQUESTS_PER_WINDOW = 5;

function getClientIp(request: NextRequest): string {
  const forwardedFor = request.headers.get("x-forwarded-for") || "";
  const realIp = request.headers.get("x-real-ip") || "";
  return forwardedFor.split(",")[0]?.trim() || realIp.trim() || "unknown";
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id: defectId } = await params;
  const admin = createSupabaseAdminClient();

  const { data: defect } = await admin
    .from("defects")
    .select("id")
    .eq("id", defectId)
    .maybeSingle();
  if (!defect) {
    return NextResponse.json({ error: "Issue not found." }, { status: 404 });
  }

  // Visibility mirrors RLS: signed-in members see hidden public comments
  // too; visitors see only visible ones. Member-discussion rows
  // (is_public = false) never appear in the public thread.
  const supabase = await createSupabaseClient();
  let userId: string | null = null;
  try {
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (user) userId = user.id;
  } catch {
    // Visitor — hidden comments stay hidden.
  }

  let query = admin
    .from("defect_comments")
    .select(COMMENT_SELECT)
    .eq("defect_id", defectId)
    .eq("is_public", true)
    .order("created_at", { ascending: true });
  if (!userId) query = query.eq("is_hidden", false);
  const { data: rows, error } = await query;
  if (error) {
    console.error("Public comments load failed.");
    return NextResponse.json({ error: "Failed to load comments." }, { status: 500 });
  }
  const comments = ((rows ?? []) as Array<{
    id: string;
    author_id: string | null;
    author_name: string | null;
    body: string;
    created_at: string;
    is_hidden: boolean;
    parent_comment_id: string | null;
  }>).filter((c) => c.body);

  // Reaction counts + the caller's own reaction, in the same response.
  const ids = comments.map((c) => c.id);
  const counts = new Map<string, { up: number; down: number; mine: "up" | "down" | null }>();
  for (const c of comments) counts.set(c.id, { up: 0, down: 0, mine: null });
  if (ids.length > 0) {
    const reactorToken = request.nextUrl.searchParams.get("reactorToken");
    const { reactorKey } = await resolveReactor(supabase, request, reactorToken);
    const { data: reactions } = await admin
      .from("comment_reactions")
      .select("comment_id, reaction, reactor_key")
      .in("comment_id", ids);
    for (const r of (reactions ?? []) as Array<{
      comment_id: string;
      reaction: string;
      reactor_key: string;
    }>) {
      const entry = counts.get(r.comment_id);
      if (!entry) continue;
      if (r.reaction === "up") entry.up += 1;
      if (r.reaction === "down") entry.down += 1;
      if (r.reactor_key === reactorKey) {
        entry.mine = r.reaction === "up" ? "up" : r.reaction === "down" ? "down" : null;
      }
    }
  }

  return NextResponse.json({
    comments: comments.map((c) => ({
      ...c,
      up: counts.get(c.id)?.up ?? 0,
      down: counts.get(c.id)?.down ?? 0,
      mine: counts.get(c.id)?.mine ?? null,
    })),
  });
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id: defectId } = await params;

  const ip = getClientIp(request);
  const rateLimit = await enforceRateLimit(`public-comment:${ip}`, MAX_REQUESTS_PER_WINDOW, WINDOW_MS);
  if (!rateLimit.allowed) {
    return NextResponse.json(
      { error: "Too many comments. Please wait a little and try again." },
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

  const normalized = {
    name: typeof (input as { name?: unknown })?.name === "string"
      ? sanitizePlainText((input as { name: string }).name, 50)
      : (input as { name?: unknown })?.name,
    body: typeof (input as { body?: unknown })?.body === "string"
      ? sanitizeMultilineText((input as { body: string }).body, 1000)
      : (input as { body?: unknown })?.body,
    parentId: typeof (input as { parentId?: unknown })?.parentId === "string"
      ? (input as { parentId: string }).parentId.trim()
      : (input as { parentId?: unknown })?.parentId,
  };

  const parsed = bodySchema.safeParse(normalized);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Enter your name and a comment to post." },
      { status: 400 },
    );
  }

  if (containsBlockedWord(parsed.data.name) || containsBlockedWord(parsed.data.body)) {
    return NextResponse.json(
      { error: "That comment can't be posted." },
      { status: 400 },
    );
  }

  const admin = createSupabaseAdminClient();
  const { data: defect } = await admin
    .from("defects")
    .select("id")
    .eq("id", defectId)
    .maybeSingle();
  if (!defect) {
    return NextResponse.json({ error: "Issue not found." }, { status: 404 });
  }

  // A signed-in member posting publicly is linked to their account (so
  // the comment shows the Member badge and they can delete it); visitors
  // post with author_id null.
  let authorId: string | null = null;
  try {
    const supabase = await createSupabaseClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (user) authorId = user.id;
  } catch {
    // No session — a visitor comment.
  }

  // A visitor post gets a delete token: the raw token goes back to that
  // browser once, only its SHA-256 hash is stored. Member posts keep
  // delete_token_hash null — members delete by account.
  let deleteToken: string | null = null;
  let deleteTokenHash: string | null = null;
  if (!authorId) {
    deleteToken = randomUUID();
    deleteTokenHash = createHash("sha256").update(deleteToken).digest("hex");
  }

  // Replies: the parent must be a visible public comment on this same
  // defect. Threads stay one level deep — replying to a reply attaches
  // to the top-level parent instead.
  let parentCommentId: string | null = null;
  if (parsed.data.parentId) {
    const { data: parent } = await admin
      .from("defect_comments")
      .select("id, defect_id, is_public, is_hidden, parent_comment_id")
      .eq("id", parsed.data.parentId)
      .maybeSingle();
    if (!parent || parent.defect_id !== defectId || !parent.is_public || parent.is_hidden) {
      return NextResponse.json(
        { error: "That comment can't be replied to." },
        { status: 400 },
      );
    }
    parentCommentId = parent.parent_comment_id ?? parent.id;
  }

  const { data: inserted, error } = await admin
    .from("defect_comments")
    .insert({
      defect_id: defectId,
      author_id: authorId,
      author_name: parsed.data.name,
      body: parsed.data.body,
      is_public: true,
      is_hidden: false,
      parent_comment_id: parentCommentId,
      delete_token_hash: deleteTokenHash,
    })
    .select(COMMENT_SELECT)
    .single();

  if (error || !inserted) {
    console.error("Public comment insert failed.");
    return NextResponse.json({ error: "Failed to post the comment." }, { status: 500 });
  }

  // The card comment counts come from the cached feed — purge it so
  // the new comment shows on the tracker right away.
  revalidatePublicDefectsFeed();

  // A visitor gets a one-time delete token back with the posted comment
  // (member posts keep delete_token_hash null — members delete by
  // account). Only the SHA-256 hash is stored; the raw token is never
  // returned by any GET.
  return NextResponse.json(
    { ok: true, comment: inserted, ...(deleteToken ? { deleteToken } : {}) },
    { status: 201 },
  );
}
