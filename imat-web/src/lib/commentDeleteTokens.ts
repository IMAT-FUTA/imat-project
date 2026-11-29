// Visitor comment delete tokens. When a visitor posts a public comment,
// the API returns a one-time delete token; the browser keeps it in
// localStorage keyed by comment id. The server stores only the SHA-256
// hash, so the token itself never lives in the database and is never
// returned by any GET. A visitor who clears storage (or posts from
// another device) loses the token — owner/admin can still delete the
// comment. Member posts get no token (members delete by account).
export const COMMENT_DELETE_TOKENS_KEY = "imat_my_comment_tokens_v1";

export function loadDeleteTokens(): Record<string, string> {
  try {
    const raw = window.localStorage.getItem(COMMENT_DELETE_TOKENS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const out: Record<string, string> = {};
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof value === "string" && value.length > 0) out[key] = value;
    }
    return out;
  } catch {
    return {};
  }
}

function writeDeleteTokens(tokens: Record<string, string>): void {
  try {
    if (Object.keys(tokens).length === 0) {
      window.localStorage.removeItem(COMMENT_DELETE_TOKENS_KEY);
    } else {
      window.localStorage.setItem(COMMENT_DELETE_TOKENS_KEY, JSON.stringify(tokens));
    }
  } catch {
    // Storage unavailable — the token is lost, the comment stays
    // deletable by owner/admin.
  }
}

export function saveDeleteToken(commentId: string, token: string): void {
  const tokens = loadDeleteTokens();
  tokens[commentId] = token;
  writeDeleteTokens(tokens);
}

export function dropDeleteToken(commentId: string): void {
  const tokens = loadDeleteTokens();
  delete tokens[commentId];
  writeDeleteTokens(tokens);
}

export function getDeleteToken(commentId: string): string | null {
  return loadDeleteTokens()[commentId] ?? null;
}
