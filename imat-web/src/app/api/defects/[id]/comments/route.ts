import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createSupabaseClient } from "@/lib/supabase/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { enforceRateLimit } from "@/lib/serverRateLimit";
import { sanitizeMultilineText, sanitizePlainText } from "@/lib/inputSanitizer";
import { containsBlockedWord } from "@/lib/badWords";

// Public comments on a defect: anyone can post, no account needed.
// The insert uses the service-role client because visitors have no auth
// session and the defect_comments INSERT policy is member-only. The
// bad-word filter runs server-side before insert; a refused comment gets
// a plain message with no hint of which word tripped it.
const bodySchema = z.object({
  name: z.string().trim().min(2).max(50),
  body: z.string().trim().min(2).max(1000),
});

const WINDOW_MS = 60 * 1000;
const MAX_REQUESTS_PER_WINDOW = 5;

function getClientIp(request: NextRequest): string {
  const forwardedFor = request.headers.get("x-forwarded-for") || "";
  const realIp = request.headers.get("x-real-ip") || "";
  return forwardedFor.split(",")[0]?.trim() || realIp.trim() || "unknown";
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

  const { data: inserted, error } = await admin
    .from("defect_comments")
    .insert({
      defect_id: defectId,
      author_id: authorId,
      author_name: parsed.data.name,
      body: parsed.data.body,
      is_public: true,
      is_hidden: false,
    })
    .select("id, author_id, author_name, body, created_at, is_hidden")
    .single();

  if (error || !inserted) {
    console.error("Public comment insert failed.");
    return NextResponse.json({ error: "Failed to post the comment." }, { status: 500 });
  }

  return NextResponse.json({ ok: true, comment: inserted }, { status: 201 });
}
