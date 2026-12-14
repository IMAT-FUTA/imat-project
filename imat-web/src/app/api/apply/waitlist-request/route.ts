import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { sanitizeEmail } from "@/lib/inputSanitizer";
import { canonicalEmail } from "@/lib/canonicalEmail";
import { enforceRateLimit } from "@/lib/serverRateLimit";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { deliverNotification } from "@/lib/notifications/deliver";

// A waitlisted applicant asks to move up the waitlist. Public endpoint
// (the applicant is signed out) — the request lands as a message row
// under their own application card on the dashboard, and reviewers are
// notified the same way a new application notifies them (bell row for
// every active owner/admin, email deferred to the hourly digest).
// No new application is created, and a rejected applicant never reaches
// here: /api/apply only answers "waitlisted" for a waitlisted email.
//
// One message per request, but a repeat within 24 hours is a duplicate
// of the one already waiting — it answers ok without inserting a second
// row, so double-clicks and re-sends never flood the card.

const bodySchema = z.object({
  email: z.string().email(),
});

function getClientIp(request: NextRequest): string {
  const forwardedFor = request.headers.get("x-forwarded-for") || "";
  const realIp = request.headers.get("x-real-ip") || "";
  return forwardedFor.split(",")[0]?.trim() || realIp.trim() || "unknown";
}

export async function POST(request: NextRequest) {
  try {
    const ip = getClientIp(request);
    const rateLimit = await enforceRateLimit(`apply-waitlist-request:${ip}`, 3, 60 * 1000);

    if (!rateLimit.allowed) {
      return NextResponse.json(
        { error: `Too many requests from this IP. Please wait ${rateLimit.retryAfterSeconds} seconds and try again.` },
        {
          status: 429,
          headers: {
            "Retry-After": String(rateLimit.retryAfterSeconds),
          },
        }
      );
    }

    let input: unknown;
    try {
      input = await request.json();
    } catch {
      return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
    }

    const rawEmail = (input as { email?: unknown })?.email;
    const parsed = bodySchema.safeParse({
      email: sanitizeEmail(typeof rawEmail === "string" ? rawEmail : ""),
    });

    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid email address." }, { status: 400 });
    }

    const email = parsed.data.email;
    const canonical = canonicalEmail(email);

    // A request is not a submission, so it has its own per-email bucket
    // (3 a day, keyed on the canonical address like the apply cap).
    const emailRateLimit = await enforceRateLimit(
      `apply-waitlist-request:email:${canonical}`,
      3,
      24 * 60 * 60 * 1000
    );
    if (!emailRateLimit.allowed) {
      return NextResponse.json(
        { error: "Too many requests from this email. Please try again tomorrow." },
        {
          status: 429,
          headers: {
            "Retry-After": String(emailRateLimit.retryAfterSeconds),
          },
        }
      );
    }

    const supabase = createSupabaseAdminClient();

    // Find the waitlisted application, canonically — the stored address
    // is as-typed, so a dotted or +tagged stored variant must match its
    // canonical twin, and a soft-deleted card must not count. The
    // pattern is escaped so %, _ and \ in an address cannot act as
    // ilike wildcards. Same guard pattern as /api/apply.
    const escapeIlike = (value: string) =>
      value.replace(/[\\%_]/g, (ch) => `\\${ch}`);
    const guardPatterns = canonical === email ? [email] : [email, canonical];
    const waitlistedRows: Array<{ id: string; email: string; applicant_name: string }> = [];
    const waitlistedResults = await Promise.all(
      guardPatterns.map((pattern) =>
        supabase
          .from("applications")
          .select("id, email, applicant_name")
          .ilike("email", escapeIlike(pattern))
          .in("status", ["waitlisted"])
          .is("deleted_at", null)
          .limit(10)
      )
    );
    for (const { data } of waitlistedResults) waitlistedRows.push(...(data ?? []));
    const application = waitlistedRows.find(
      (row) => canonicalEmail(row.email) === canonical
    );

    if (!application) {
      return NextResponse.json(
        { error: "No waitlisted application was found for this email." },
        { status: 409 }
      );
    }

    const reference = `IMAT-${application.id.slice(0, 8).toUpperCase()}`;

    // A request made within the last 24 hours is already sitting under
    // the card — answer ok without a second row.
    const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const { data: recent } = await supabase
      .from("application_messages")
      .select("id")
      .eq("application_id", application.id)
      .eq("kind", "waitlist_request")
      .gte("created_at", since)
      .limit(1);

    if (recent && recent.length > 0) {
      return NextResponse.json({ ok: true, alreadyRequested: true, reference });
    }

    const { error: insertError } = await supabase.from("application_messages").insert([
      {
        application_id: application.id,
        kind: "waitlist_request",
        body: "Asked to move up the waitlist.",
      },
    ]);

    if (insertError) {
      console.error("Waitlist request: failed to save the message.");
      return NextResponse.json({ error: "Could not save your request. Please try again." }, { status: 500 });
    }

    // Reviewers need to see this in the bell, the same way a new
    // application lights it up. Email is deferred: one request must not
    // mean one email — the hourly digest carries it in a batch.
    // Delivery never throws and never fails the request.
    try {
      const { data: reviewers } = await supabase
        .from("users")
        .select("id")
        .eq("status", "active")
        .in("role", ["owner", "admin"]);
      const reviewerIds = (reviewers ?? []).map((row) => row.id);
      if (reviewerIds.length > 0) {
        await deliverNotification({
          recipientIds: reviewerIds,
          actorId: null,
          type: "approval",
          event: "approvals",
          title: `Waitlist request from ${application.applicant_name}`,
          body: `${application.applicant_name} asked to move up the waitlist — reference ${reference}.`,
          href: `/dashboard/applications?application=${application.id}`,
          tag: `waitlist-request-${application.id}`,
          inAppForAllActive: true,
          deferEmail: true,
        });
      }
    } catch (notifyError) {
      console.warn("Waitlist request notification failed.", notifyError);
    }

    return NextResponse.json({ ok: true, reference });
  } catch {
    console.error("Waitlist request API error.");
    return NextResponse.json({ error: "Unexpected server error." }, { status: 500 });
  }
}
