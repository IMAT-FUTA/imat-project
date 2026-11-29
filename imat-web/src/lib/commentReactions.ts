import { createHash } from "crypto";
import type { SupabaseClient } from "@supabase/supabase-js";

// Reactor identity for comment reactions. Members are keyed by their
// user id; visitors by a stable token they keep in localStorage
// (imat_comment_reactor_v1). The server also records a hash of the
// client IP alongside each reaction for abuse limiting — raw IPs are
// never stored. If a visitor arrives with no token (e.g. storage
// blocked), the IP hash is the fallback key so reacting still works.
export const VISITOR_REACTOR_TOKEN_KEY = "imat_comment_reactor_v1";

export function getClientIp(request: Request): string {
  const forwardedFor = request.headers.get("x-forwarded-for") || "";
  const realIp = request.headers.get("x-real-ip") || "";
  return forwardedFor.split(",")[0]?.trim() || realIp.trim() || "unknown";
}

export function hashIp(ip: string): string {
  return createHash("sha256").update(ip).digest("hex");
}

export async function resolveReactor(
  supabase: SupabaseClient,
  request: Request,
  reactorToken?: string | null,
): Promise<{ reactorKey: string; ipHash: string }> {
  const ip = getClientIp(request);
  const ipHash = hashIp(ip);
  let userId: string | null = null;
  try {
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (user) userId = user.id;
  } catch {
    // No session — a visitor reaction.
  }
  if (userId) return { reactorKey: `member:${userId}`, ipHash };
  const token = typeof reactorToken === "string" ? reactorToken.trim() : "";
  if (token.length >= 2 && token.length <= 100) {
    return { reactorKey: `visitor:${token}`, ipHash };
  }
  return { reactorKey: `ip:${ipHash.slice(0, 32)}`, ipHash };
}
