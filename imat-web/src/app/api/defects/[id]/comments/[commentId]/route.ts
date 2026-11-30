import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createHash } from "crypto";
import { createSupabaseClient } from "@/lib/supabase/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { enforceRateLimit } from "@/lib/serverRateLimit";
import { isAdminOrOwner } from "@/lib/access";
import { revalidatePublicDefectsFeed } from "@/lib/revalidateFeed";

// Delete a comment. Three ways in:
// (a) the signed-in author; (b) owner/admin; (c) a visitor holding the
// delete token issued when the comment was posted — the request body
// carries { deleteToken }, checked against the stored SHA-256 hash.
// A token is never accepted for a member-owned comment, and the hash
// column is never returned by any GET. Guessing is infeasible: tokens
// are UUIDs (122 bits) stored only as hashes, and the route is rate
// limited to 10/min per IP. Deleting a parent removes its replies too
// (DB cascade). The write uses the service-role client after the
// caller is verified here, so no blanket DELETE policy is needed.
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
  { params }: { params: Promise<{ id: string; commentId: string }> },
) {
  const { id: defectId, commentId } = await params;

  const ip = getClientIp(request);
  const rateLimit = await enforceRateLimit(`comment-delete:${ip}`, MAX_REQUESTS_PER_WINDOW, WINDOW_MS);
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
    // No body — a signed-in member deleting their own comment.
  }
  const parsed = bodySchema.safeParse(input);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid delete request." }, { status: 400 });
  }

  const admin = createSupabaseAdminClient();
  const { data: comment } = await admin
    .from("defect_comments")
    .select("id, defect_id, author_id, delete_token_hash")
    .eq("id", commentId)
    .eq("defect_id", defectId)
    .maybeSingle();
  if (!comment) {
    return NextResponse.json({ error: "Comment not found." }, { status: 404 });
  }

  // Signed-in path: author or owner/admin.
  let allowed = false;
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
      if (isAdminOrOwner(profile?.role ?? null) || user.id === comment.author_id) {
        allowed = true;
      }
    }
  } catch {
    // No session — fall through to the token path.
  }

  // Visitor path: only for visitor-owned comments (author_id null) that
  // carry a token hash, and only with the matching token.
  if (!allowed && comment.author_id === null && comment.delete_token_hash) {
    const supplied = parsed.data.deleteToken;
    if (supplied) {
      const suppliedHash = createHash("sha256").update(supplied).digest("hex");
      if (suppliedHash === comment.delete_token_hash) allowed = true;
    }
  }

  if (!allowed) {
    return NextResponse.json(
      { error: "You can't delete this comment." },
      { status: 403 },
    );
  }

  const { error } = await admin.from("defect_comments").delete().eq("id", commentId);
  if (error) {
    console.error("Comment delete failed.");
    return NextResponse.json({ error: "Failed to delete the comment." }, { status: 500 });
  }

  // The card comment counts come from the cached feed — purge it so
  // the count drops on the tracker right away.
  revalidatePublicDefectsFeed();

  return NextResponse.json({ ok: true });
}
