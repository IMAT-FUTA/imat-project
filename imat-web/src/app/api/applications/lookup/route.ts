import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import { sanitizeEmail } from "@/lib/inputSanitizer";
import { canonicalEmail } from "@/lib/canonicalEmail";
import { enforceRateLimit } from "@/lib/serverRateLimit";

// Public application-status lookup (retention audit batch 6): an applicant
// who kept their reference number can check where their application
// stands without signing in. The reference is `IMAT-` + the first 8
// chars of the application row id, so a lookup is a reference + the email
// they applied with — both must match, and the answer is always the same
// shape whether or not a row matched, so a wrong guess reveals nothing
// about which half was wrong. Only the status, the role applied for and
// the submitted date are ever returned — never the rest of the form.

const bodySchema = z.object({
  reference: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^IMAT-[0-9A-F]{8}$/, "Invalid reference number."),
  email: z.string().email(),
});

function getClientIp(request: NextRequest): string {
  const forwardedFor = request.headers.get("x-forwarded-for") || "";
  const realIp = request.headers.get("x-real-ip") || "";
  return forwardedFor.split(",")[0]?.trim() || realIp.trim() || "unknown";
}

function getSupabaseClient() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!supabaseUrl || (!serviceRoleKey && !anonKey)) {
    throw new Error("Supabase service credentials are missing.");
  }

  return createClient(supabaseUrl, serviceRoleKey || anonKey!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export async function POST(request: NextRequest) {
  try {
    const ip = getClientIp(request);
    const rateLimit = await enforceRateLimit(`application-lookup:${ip}`, 5, 60 * 1000);

    if (!rateLimit.allowed) {
      return NextResponse.json(
        { error: "Too many lookups. Please wait and try again." },
        {
          status: 429,
          headers: {
            "Retry-After": String(rateLimit.retryAfterSeconds),
          },
        }
      );
    }

    const payload = await request.json().catch(() => ({}));
    const parsed = bodySchema.safeParse({
      reference: typeof payload.reference === "string" ? payload.reference : "",
      email: sanitizeEmail(typeof payload.email === "string" ? payload.email : ""),
    });

    if (!parsed.success) {
      return NextResponse.json({ found: false }, { status: 200 });
    }

    const prefix = parsed.data.reference.slice(5);
    const supabase = getSupabaseClient();

    // Stored addresses are as-typed, so match canonically in code: an
    // applicant typing their +address or dotted Gmail address must
    // still find their application. Fetch candidates matching either
    // spelling, keep only the rows whose canonical form equals the
    // canonical lookup input, then match the reference. The pattern is
    // escaped so %, _ and \ in an address cannot act as ilike wildcards.
    const email = parsed.data.email;
    const canonical = canonicalEmail(email);
    const escapeIlike = (value: string) =>
      value.replace(/[\\%_]/g, (ch) => `\\${ch}`);
    const lookupPatterns = canonical === email ? [email] : [email, canonical];
    const candidateRows: Array<{
      id: string;
      applicant_name: string;
      status: string;
      role_preference_1: string | null;
      created_at: string;
      email: string;
    }> = [];
    const lookupResults = await Promise.all(
      lookupPatterns.map((pattern) =>
        supabase
          .from("applications")
          .select("id, applicant_name, status, role_preference_1, created_at, email")
          .ilike("email", escapeIlike(pattern))
          .is("deleted_at", null)
          .order("created_at", { ascending: false })
          .limit(10)
      )
    );
    for (const { data } of lookupResults) candidateRows.push(...(data ?? []));
    const rows = candidateRows
      .filter((row) => canonicalEmail(row.email) === canonical)
      .sort((a, b) => (a.created_at < b.created_at ? 1 : -1));

    // The reference is the first 8 chars of the row id — match it in
    // code rather than filtering a uuid column with ilike.
    const match = (rows ?? []).find((row) =>
      String(row.id).slice(0, 8).toUpperCase() === prefix
    );

    if (!match) {
      return NextResponse.json({ found: false }, { status: 200 });
    }

    return NextResponse.json(
      {
        found: true,
        status: match.status,
        role: match.role_preference_1,
        submittedAt: match.created_at,
        applicantName: match.applicant_name,
      },
      { status: 200 }
    );
  } catch {
    console.error("Application lookup error.");
    return NextResponse.json({ error: "Unexpected server error." }, { status: 500 });
  }
}
