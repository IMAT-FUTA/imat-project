import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";
import { sanitizeEmail, sanitizeMultilineText, sanitizeNumericText, sanitizePlainText, sanitizePhoneNumber } from "@/lib/inputSanitizer";
import { canonicalEmail } from "@/lib/canonicalEmail";
import { isDisposableEmailDomain } from "@/lib/disposableEmailDomains";
import { enforceRateLimit } from "@/lib/serverRateLimit";
import { sendEmail, applicationReceivedEmail } from "@/lib/email";
import { deliverNotification } from "@/lib/notifications/deliver";
import { toRoleLabel } from "@/lib/roleHierarchy";

const WEB_APP_URL = process.env.GOOGLE_APPS_SCRIPT_APPLY_URL;

const bodySchema = z.object({
  fullName: z.string().min(1).max(120),
  matricNumber: z.string().min(1).max(40),
  gender: z.string().min(1).max(20),
  level: z.string().min(1).max(8),
  email: z.string().email(),
  phone: z.string().min(7).max(20),
  address: z.string().max(200).optional().default(""),
  cgpaAbove3: z.enum(["Yes", "No"]),
  graduationYear: z.string().max(4).optional().default(""),
  leadership: z.string().max(10).optional().default(""),
  leadershipDetail: z.string().max(1000).optional().default(""),
  workingGroups: z.array(z.string()).max(2),
  positions: z
    .array(
      z.enum([
        "president",
        "vice_president",
        "secretary",
        "financial_secretary",
        "technical_officer",
        "advocacy_officer",
        "hse_officer",
        "member",
        // Group-filtered positions opened by the working-group picker.
        "documentation_officer",
        "field_officer",
      ])
    )
    .min(1)
    .max(10),
  skills: z.array(z.string()).max(20),
  otherSkills: z.string().max(300).optional().default(""),
  motivation: z.string().min(1).max(4000),
  timeCommitment: z.string().min(1).max(100),
  refereeName: z.string().max(120).optional().default(""),
  refereeDept: z.string().max(120).optional().default(""),
  refereeEmail: z.union([z.string().email(), z.literal("")]).optional().default(""),
  refereePhone: z.string().max(20).optional().default(""),
  agreement: z.string().min(1),
  signature: z.string().min(1).max(120),
  honeypot: z.string().optional().default(""),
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
    if (!WEB_APP_URL) {
      return NextResponse.json(
        { error: "Application integration is not configured yet." },
        { status: 503 }
      );
    }

    const ip = getClientIp(request);
    const rateLimit = await enforceRateLimit(`apply:${ip}`, 3, 60 * 1000);

    if (!rateLimit.allowed) {
      return NextResponse.json(
        { error: `Too many submissions from this IP. Please wait ${rateLimit.retryAfterSeconds} seconds and try again.` },
        {
          status: 429,
          headers: {
            "Retry-After": String(rateLimit.retryAfterSeconds),
          },
        }
      );
    }

    const payload = await request.json();
    const parsed = bodySchema.safeParse({
      ...payload,
      fullName: sanitizePlainText(payload.fullName ?? "", 120),
      matricNumber: sanitizePlainText(payload.matricNumber ?? "", 40),
      gender: sanitizePlainText(payload.gender ?? "", 20),
      level: sanitizeNumericText(payload.level ?? "", 8),
      email: sanitizeEmail(payload.email ?? ""),
      phone: sanitizePhoneNumber(payload.phone ?? ""),
      address: sanitizePlainText(payload.address ?? "", 200),
      cgpaAbove3: sanitizePlainText(payload.cgpaAbove3 ?? "", 8),
      graduationYear: sanitizeNumericText(payload.graduationYear ?? "", 4),
      leadership: sanitizePlainText(payload.leadership ?? "", 10),
      leadershipDetail: sanitizeMultilineText(payload.leadershipDetail ?? "", 1000),
      workingGroups: Array.isArray(payload.workingGroups) ? payload.workingGroups.map((value: string) => sanitizePlainText(value, 120)) : [],
      positions: Array.isArray(payload.positions) ? payload.positions.map((value: string) => sanitizePlainText(value, 120)) : [],
      skills: Array.isArray(payload.skills) ? payload.skills.map((value: string) => sanitizePlainText(value, 120)) : [],
      otherSkills: sanitizePlainText(payload.otherSkills ?? "", 300),
      motivation: sanitizeMultilineText(payload.motivation ?? "", 4000),
      timeCommitment: sanitizePlainText(payload.timeCommitment ?? "", 100),
      refereeName: sanitizePlainText(payload.refereeName ?? "", 120),
      refereeDept: sanitizePlainText(payload.refereeDept ?? "", 120),
      refereeEmail: sanitizeEmail(payload.refereeEmail ?? ""),
      refereePhone: sanitizePhoneNumber(payload.refereePhone ?? ""),
      agreement: sanitizePlainText(payload.agreement ?? "", 40),
      signature: sanitizePlainText(payload.signature ?? "", 120),
      honeypot: sanitizePlainText(payload.honeypot ?? "", 120),
    });

    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid application payload." }, { status: 400 });
    }

    if (parsed.data.honeypot) {
      return NextResponse.json({ error: "Invalid application payload." }, { status: 400 });
    }

    // The stored address is exactly as typed (lowercased/trimmed by
    // sanitizeEmail) — never the dot-stripped form. The canonical form
    // (plus-tag stripped; Gmail dots removed; googlemail mapped to
    // gmail) is for COMPARISON ONLY: two spellings that reach the same
    // inbox count as one person. First variant wins: it is accepted
    // as-is, and a later variant that canonicalizes to the same address
    // is rejected as a duplicate / matched as the same member.
    const email = parsed.data.email;
    const canonical = canonicalEmail(email);

    // Temporary-mail addresses are not accepted: the applicant must use
    // a real mailbox they keep, like Gmail or Yahoo. The referee's
    // email is not checked here.
    const applicantDomain = email.slice(email.lastIndexOf("@") + 1);
    if (isDisposableEmailDomain(applicantDomain)) {
      return NextResponse.json(
        { error: "Please use a real email address, like Gmail or Yahoo — temporary email addresses are not accepted." },
        { status: 400 }
      );
    }

    // Per-email cap, on top of the per-IP 3/min limit: at most 3
    // submissions a day from one address. Keyed on the canonical
    // address so plus-variants share one bucket.
    const emailRateLimit = await enforceRateLimit(`apply:email:${canonical}`, 3, 24 * 60 * 60 * 1000);
    if (!emailRateLimit.allowed) {
      return NextResponse.json(
        { error: "Too many submissions from this email. Please try again tomorrow." },
        {
          status: 429,
          headers: {
            "Retry-After": String(emailRateLimit.retryAfterSeconds),
          },
        }
      );
    }

    const supabase = getSupabaseClient();

    // Duplicate guards, before anything is recorded. Stored addresses
    // are as-typed, so a canonical ilike alone would miss a dotted or
    // +tagged stored variant: fetch candidates matching either spelling
    // and compare canonically in code. The pattern is escaped so %, _
    // and \ in an address cannot act as ilike wildcards. Soft-deleted
    // rows do not count: a card removed from the queue must not block a
    // fresh application — the earlier application still shows in the
    // history.
    const escapeIlike = (value: string) =>
      value.replace(/[\\%_]/g, (ch) => `\\${ch}`);
    const guardPatterns = canonical === email ? [email] : [email, canonical];
    const pendingRows: Array<{ id: string; email: string }> = [];
    const pendingResults = await Promise.all(
      guardPatterns.map((pattern) =>
        supabase
          .from("applications")
          .select("id, email")
          .ilike("email", escapeIlike(pattern))
          .in("status", ["submitted", "under_review"])
          .is("deleted_at", null)
          .limit(10)
      )
    );
    for (const { data } of pendingResults) pendingRows.push(...(data ?? []));
    const pendingApplication = pendingRows.find(
      (row) => canonicalEmail(row.email) === canonical
    );

    if (pendingApplication) {
      // A still-waiting application gets a proper pop-up (not a bare
      // toast): the client opens the pending-application modal with the
      // reference, so the applicant can quote it when asking.
      return NextResponse.json(
        {
          error: "You already have an application under review.",
          code: "pending_application",
          reference: `IMAT-${pendingApplication.id.slice(0, 8).toUpperCase()}`,
        },
        { status: 409 }
      );
    }

    // A waitlisted applicant who applies again must NOT get a second
    // application: they get the waitlist pop-up instead, with a
    // "Request to move up the waitlist" action (POST
    // /api/apply/waitlist-request). Rejected applicants fall through
    // below and re-apply normally — no pop-up, no block. Same
    // canonical comparison and soft-delete exclusion as the pending
    // guard above.
    const waitlistedRows: Array<{ id: string; email: string }> = [];
    const waitlistedResults = await Promise.all(
      guardPatterns.map((pattern) =>
        supabase
          .from("applications")
          .select("id, email")
          .ilike("email", escapeIlike(pattern))
          .in("status", ["waitlisted"])
          .is("deleted_at", null)
          .limit(10)
      )
    );
    for (const { data } of waitlistedResults) waitlistedRows.push(...(data ?? []));
    const waitlistedApplication = waitlistedRows.find(
      (row) => canonicalEmail(row.email) === canonical
    );

    if (waitlistedApplication) {
      return NextResponse.json(
        {
          error: "You are on the waitlist for this application.",
          code: "waitlisted",
        },
        { status: 409 }
      );
    }

    // Only a current member is blocked from applying again. Someone
    // whose membership ended (inactive / graduated) is applying for a
    // new cycle, so they go through — the review page shows them as
    // previously a member. "pending" is blocked too: they were already
    // accepted and only need their setup email, which the already-member
    // modal offers; a second application would just be a duplicate.
    // Same canonical comparison as the duplicate guard: a stored
    // dotted or +tagged address must match its canonical twin.
    const memberRows: Array<{ id: string; email: string; status: string | null }> = [];
    const memberResults = await Promise.all(
      guardPatterns.map((pattern) =>
        supabase
          .from("users")
          .select("id, email, status")
          .ilike("email", escapeIlike(pattern))
          .limit(10)
      )
    );
    for (const { data } of memberResults) memberRows.push(...(data ?? []));
    const existingMember = memberRows.find(
      (row) => canonicalEmail(row.email) === canonical
    );

    if (existingMember && (existingMember.status === "active" || existingMember.status === "pending")) {
      return NextResponse.json(
        { error: "This email already belongs to a member.", code: "already_member" },
        { status: 409 }
      );
    }

    // The declaration date is stamped here, server-side, at submission
    // time — the form no longer asks the applicant for it, so it cannot
    // be backdated. It rides into the sheet mirror and the DB row alike.
    // Stamped in Africa/Lagos (WAT, UTC+1): a UTC date would read as the
    // previous day for submissions between 00:00 and 00:59 WAT.
    const signatureDate = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Africa/Lagos",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());

    // The application joins the open intake cycle when there is one,
    // so "slots filled" is real and an accepted applicant lands in
    // that cycle as a member. No open cycle means no attachment — and
    // a failed lookup must never fail the application itself.
    let openCycleId: string | null = null;
    try {
      const { data: openCycle } = await supabase
        .from("intake_cycles")
        .select("id")
        .eq("is_active", true)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      openCycleId = openCycle?.id ?? null;
    } catch {
      openCycleId = null;
    }

    const payloadForAppsScript = {
      fullName: parsed.data.fullName,
      matricNumber: parsed.data.matricNumber,
      gender: parsed.data.gender,
      level: parsed.data.level,
      email,
      phone: parsed.data.phone,
      address: parsed.data.address,
      cgpa: parsed.data.cgpaAbove3,
      graduationYear: parsed.data.graduationYear,
      leadership: parsed.data.leadership,
      leadershipDetail: parsed.data.leadershipDetail,
      workingGroups: parsed.data.workingGroups,
      positions: parsed.data.positions,
      skills: parsed.data.skills,
      otherSkills: parsed.data.otherSkills,
      motivation: parsed.data.motivation,
      timeCommitment: parsed.data.timeCommitment,
      refereeName: parsed.data.refereeName,
      refereeDept: parsed.data.refereeDept,
      refereeEmail: parsed.data.refereeEmail,
      refereePhone: parsed.data.refereePhone,
      agreement: parsed.data.agreement,
      signature: parsed.data.signature,
      signatureDate,
    };

    const gasResponse = await fetch(WEB_APP_URL, {
      method: "POST",
      headers: { "Content-Type": "text/plain" },
      body: JSON.stringify(payloadForAppsScript),
    });

    if (!gasResponse.ok) {
      console.warn(`GAS submit returned non-OK (${gasResponse.status}).`);
    }

    // The form asks only whether the CGPA is above 3.00 — the exact
    // number is never collected. Store the Yes/No answer only.
    const { data: inserted, error } = await supabase.from("applications").insert([
      {
        applicant_name: parsed.data.fullName,
        matric_no: parsed.data.matricNumber,
        email,
        level: Number.parseInt(parsed.data.level, 10) || 0,
        cgpa: null,
        cgpa_above_3: parsed.data.cgpaAbove3 === "Yes",
        phone: parsed.data.phone,
        gender: parsed.data.gender,
        address: parsed.data.address || null,
        graduation_year: parsed.data.graduationYear || null,
        leadership: parsed.data.leadership || null,
        leadership_detail: parsed.data.leadershipDetail || null,
        working_groups: parsed.data.workingGroups,
        skills: parsed.data.skills,
        other_skills: parsed.data.otherSkills || null,
        time_commitment: parsed.data.timeCommitment,
        referee_name: parsed.data.refereeName || null,
        referee_dept: parsed.data.refereeDept || null,
        referee_email: parsed.data.refereeEmail || null,
        referee_phone: parsed.data.refereePhone || null,
        agreement: parsed.data.agreement,
        signature: parsed.data.signature,
        signature_date: signatureDate,
        department: "Civil Engineering",
        role_preference_1: parsed.data.positions[0] || "",
        role_preference_2: parsed.data.positions[1] || null,
        role_preference_3: parsed.data.positions[2] || null,
        motivation_statement: parsed.data.motivation,
        cv_url: "",
        status: "submitted",
        ...(openCycleId ? { cycle_id: openCycleId } : {}),
      },
    ])
      .select("id")
      .single();

    if (error) {
      console.error("Application insert failed.");
      return NextResponse.json({ error: "Failed to save application." }, { status: 500 });
    }

    // Short reference for the applicant to quote if they ever ask about
    // their application (first 8 chars of the row id). Computed before the
    // confirmation email so the email can carry it too.
    const reference = inserted?.id ? `IMAT-${String(inserted.id).slice(0, 8).toUpperCase()}` : "";

    // Notify the applicant that their application was received. A failed
    // email must not fail the application itself.
    try {
      await sendEmail({ to: email, type: "application_received", ...applicationReceivedEmail(parsed.data.fullName, reference) });
    } catch (emailError) {
      console.error("Application-received email failed.", emailError);
    }

    // Reviewers need to see this in the bell: until now a new application
    // created no notification at all, so the bell stayed empty while
    // applications waited and reviewers only found them on the
    // applications page. One notification per application, reviewers
    // only — the applicant is never notified here. The in-app row is
    // created for every active owner/admin (the bell must light up);
    // email and push still follow each reviewer's own preferences.
    // The email is deferred (deferEmail): one application must not mean
    // one email, or a hundred applications would spam every reviewer.
    // The hourly digest (POST /api/notifications/digest, same hourly
    // job as the news publish) emails one summary per reviewer instead.
    // Delivery never throws and never fails the submission.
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
          title: `New application from ${parsed.data.fullName}`,
          body: `Applied for ${toRoleLabel(parsed.data.positions[0])} — reference ${reference}.`,
          href: "/dashboard/applications",
          tag: `application-${inserted?.id ?? reference}`,
          inAppForAllActive: true,
          deferEmail: true,
        });
      }
    } catch (notifyError) {
      console.warn("Application reviewer notification failed.", notifyError);
    }

    return NextResponse.json({ ok: true, reference }, { status: 201 });
  } catch {
    console.error("Apply API error.");
    return NextResponse.json({ error: "Unexpected server error." }, { status: 500 });
  }
}
