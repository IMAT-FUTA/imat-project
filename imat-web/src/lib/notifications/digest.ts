// Hourly digest of new-application emails.
//
// New applications create one in-app notification row per active
// owner/admin reviewer (the bell, instant and grouped) but defer the
// email: deliverNotification with deferEmail leaves email_sent_at null.
// This job emails ONE summary per opted-in reviewer per run — "N new
// applications waiting", with the latest few applicants — instead of one
// email per application. A row is emailed only once: rows with
// email_sent_at set are never re-selected. Only reviewers who opted in
// (notifications on + approvals toggle on) get the mail; the bell is the
// instant channel and is unaffected. Per-reviewer failures are logged
// and never stop the others. Never throws: any unexpected error is
// logged and returned as counts.

import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { notificationEmail, sendEmail } from "@/lib/email";

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || "https://imat-futa.vercel.app";

// Only applications from the last 7 days count as "new" for a digest:
// anything older is already visible in the bell, and a reviewer who
// only just switched notifications on should not get a summary of
// months-old applications.
const DIGEST_WINDOW_DAYS = 7;
// How many of the latest applicants the summary names; the rest are
// counted as "and N more".
const LISTED_APPLICANTS = 5;

export type ApplicationDigestResult = {
  reviewersChecked: number;
  reviewersEmailed: number;
  notificationsCovered: number;
  failed: number;
};

type ReviewerRow = {
  id: string;
  email: string | null;
};

type ApplicationRow = {
  id: string;
  title: string;
  body: string;
  created_at: string;
};

/** "New application from Ada" + "Applied for Member — reference IMAT-XXXX." → "Ada — Member (IMAT-XXXX)". */
function describeApplicant(row: ApplicationRow): string {
  const name = row.title.replace(/^New application from /, "").trim() || "An applicant";
  const match = row.body.match(/^Applied for (.+?) — reference (IMAT-[A-Z0-9]+)/);
  if (match) return `${name} — ${match[1]} (${match[2]})`;
  return name;
}

export async function sendApplicationDigest(): Promise<ApplicationDigestResult> {
  const counts: ApplicationDigestResult = {
    reviewersChecked: 0,
    reviewersEmailed: 0,
    notificationsCovered: 0,
    failed: 0,
  };

  try {
    const supabase = createSupabaseAdminClient();

    // Reviewers who want application mail: active owners/admins with
    // notifications on and the approvals toggle on. Regular members and
    // anyone who opted out never get the digest.
    const { data: reviewers, error: reviewersError } = await supabase
      .from("users")
      .select("id, email")
      .eq("status", "active")
      .in("role", ["owner", "admin"])
      .eq("notifications_enabled", true)
      .eq("notify_approvals", true);

    if (reviewersError) {
      console.warn("Application digest: unable to load reviewers.", reviewersError);
      return counts;
    }

    const windowStart = new Date(Date.now() - DIGEST_WINDOW_DAYS * 24 * 60 * 60 * 1000).toISOString();

    for (const reviewer of (reviewers ?? []) as ReviewerRow[]) {
      counts.reviewersChecked += 1;
      if (!reviewer.email) continue;

      // Application rows are the only "approval" rows, all titled
      // "New application from …" (the notifications table has no event
      // column, so the title prefix is the guard). Only rows nobody has
      // emailed yet, and only recent ones.
      const { data: rows, error: rowsError } = await supabase
        .from("notifications")
        .select("id, title, body, created_at")
        .eq("recipient_id", reviewer.id)
        .eq("type", "approval")
        .like("title", "New application from %")
        .is("email_sent_at", null)
        .gte("created_at", windowStart)
        .order("created_at", { ascending: true });

      if (rowsError) {
        console.warn("Application digest: unable to load rows.", { reviewerId: reviewer.id, error: rowsError });
        counts.failed += 1;
        continue;
      }

      const pending = (rows ?? []) as ApplicationRow[];
      if (pending.length === 0) continue;

      const latest = pending.slice(-LISTED_APPLICANTS).reverse();
      const extra = pending.length - latest.length;
      const title = `${pending.length} new application${pending.length === 1 ? "" : "s"} waiting`;
      const body =
        `${pending.length} new application${pending.length === 1 ? " is" : "s are"} waiting for review. ` +
        `Latest: ${latest.map(describeApplicant).join("; ")}${extra > 0 ? `; and ${extra} more` : ""}.`;
      const template = notificationEmail({
        title,
        body,
        url: `${SITE_URL}/dashboard/applications`,
      });

      const result = await sendEmail({
        to: reviewer.email,
        type: "notification",
        subject: template.subject,
        html: template.html,
        text: template.text,
      });

      if (!result.ok) {
        console.warn("Application digest: email failed.", { reviewerId: reviewer.id, error: result.error });
        counts.failed += 1;
        continue;
      }

      const { error: markError } = await supabase
        .from("notifications")
        .update({ email_sent_at: new Date().toISOString() })
        .in("id", pending.map((row) => row.id));

      if (markError) {
        console.warn("Application digest: sent but could not mark rows.", { reviewerId: reviewer.id, error: markError });
        counts.failed += 1;
        continue;
      }

      counts.reviewersEmailed += 1;
      counts.notificationsCovered += pending.length;
    }
  } catch (error) {
    console.warn("Application digest: unexpected error.", error);
  }

  return counts;
}
