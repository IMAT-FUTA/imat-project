// Retry for failed Mail Log entries (owner/admin only — the caller checks
// the role; this module only rebuilds and re-sends).
//
// The log never stored the sent body until the 20261129_email_log_bodies
// migration, so a failed row is retried in two ways:
//   1. Verbatim — the row has body_html/body_text (every send logged after
//      the migration). The exact same mail goes out again.
//   2. Rebuilt — older rows are rebuilt from their source record, but only
//      for types whose content is deterministic: application_received,
//      contact_received, contact_reply, announcement, rejection.
//      acceptance / invite / password_reset cannot be rebuilt — their
//      content included a one-time Supabase link that is long expired
//      (acceptance and invite have their own resend flows), and general
//      mail has no known source. Those rows are not retryable and the UI
//      says so instead of offering a Retry button.

import {
  announcementEmail,
  applicationReceivedEmail,
  contactReceivedEmail,
  contactReplyEmail,
  rejectionEmail,
  sendEmail,
  type EmailTemplate,
} from "@/lib/email";
import { getAnnouncementHref } from "@/lib/news";
import { markdownToPlainText } from "@/lib/markdown";
import { parseVideoUrl } from "@/lib/video";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

export type FailedLogRow = {
  id: string;
  type: string;
  recipient: string;
  subject: string;
  body_html: string | null;
  body_text: string | null;
};

export type RetryCheck = {
  retryable: boolean;
  reason?: string;
};

export type RetryResult = {
  ok: boolean;
  error?: string;
  notRetryable?: boolean;
  reason?: string;
};

/** Types whose mail can be rebuilt from a source record (old rows). */
const REBUILDABLE_TYPES = new Set([
  "application_received",
  "contact_received",
  "contact_reply",
  "announcement",
  "rejection",
]);

function normalizeJoined<T>(value: T | T[] | null): T | null {
  return Array.isArray(value) ? (value[0] ?? null) : value;
}

/**
 * Rebuild the template for an old failed row (no stored body) from its
 * source record. Returns null when the source record is gone or the type
 * cannot be rebuilt — the caller turns that into "not retryable".
 */
async function rebuildTemplate(log: FailedLogRow): Promise<EmailTemplate | null> {
  const admin = createSupabaseAdminClient();

  switch (log.type) {
    case "application_received": {
      const { data } = await admin
        .from("applications")
        .select("id, applicant_name")
        .eq("email", log.recipient)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (!data?.applicant_name) return null;
      const reference = data.id ? `IMAT-${String(data.id).slice(0, 8).toUpperCase()}` : "";
      return applicationReceivedEmail(data.applicant_name, reference);
    }

    case "contact_received": {
      const { data } = await admin
        .from("contact_messages")
        .select("name, subject")
        .eq("email", log.recipient)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (!data?.name || !data?.subject) return null;
      return contactReceivedEmail(data.name, data.subject);
    }

    case "contact_reply": {
      const { data } = await admin
        .from("contact_messages")
        .select("name, subject, reply_text")
        .eq("email", log.recipient)
        .not("reply_text", "is", null)
        .order("replied_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (!data?.name || !data?.subject || !data?.reply_text) return null;
      return contactReplyEmail(data.name, data.subject, data.reply_text);
    }

    case "announcement": {
      const title = log.subject.replace(/^IMAT News: /, "");
      const { data } = await admin
        .from("announcements")
        .select(
          "id, slug, title, body, excerpt, video_url, author:users!announcements_author_id_fkey(full_name)",
        )
        .eq("title", title)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (!data?.title) return null;
      const author = normalizeJoined(
        data.author as { full_name: string | null } | { full_name: string | null }[] | null,
      );
      const authorName = author?.full_name ?? "IMAT Official";
      const excerpt =
        (data.excerpt as string | null)?.trim() ||
        markdownToPlainText(data.body ?? "").slice(0, 180) ||
        data.title;
      const video = data.video_url ? parseVideoUrl(data.video_url as string) : null;
      const siteUrl =
        process.env.NEXT_PUBLIC_SITE_URL || "https://imat-futa.vercel.app";
      const url = `${siteUrl}${getAnnouncementHref((data.slug as string | null) ?? data.id)}`;
      return announcementEmail({ authorName, title: data.title, excerpt, url, video });
    }

    case "rejection": {
      const { data } = await admin
        .from("applications")
        .select("applicant_name, review_notes")
        .eq("email", log.recipient)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (!data?.applicant_name) return null;
      return rejectionEmail(data.applicant_name, data.review_notes ?? undefined);
    }

    default:
      return null;
  }
}

/**
 * Can this failed row be retried? Verbatim when the body was stored;
 * otherwise only the rebuildable types with their source record still
 * present. Pure read — safe to call from the mail-log page render.
 */
export async function checkRetryable(log: FailedLogRow): Promise<RetryCheck> {
  if (log.body_html) {
    return { retryable: true };
  }
  if (!REBUILDABLE_TYPES.has(log.type)) {
    return {
      retryable: false,
      reason:
        "This email cannot be retried — it contained a one-time link or content that is no longer available.",
    };
  }
  const template = await rebuildTemplate(log);
  if (!template) {
    return {
      retryable: false,
      reason: "This email cannot be retried — its original record is no longer available.",
    };
  }
  return { retryable: true };
}

/**
 * Re-send a failed log row. The send itself is not logged as a new row
 * (skipLog); instead the original row is updated in place — sent with the
 * new Resend id on success, error refreshed on failure — so one row still
 * means one send event.
 */
export async function retryFailedLog(log: FailedLogRow): Promise<RetryResult> {
  let template: EmailTemplate | null = null;

  if (log.body_html) {
    template = {
      subject: log.subject,
      html: log.body_html,
      text: log.body_text ?? "",
    };
  } else {
    if (!REBUILDABLE_TYPES.has(log.type)) {
      return {
        ok: false,
        notRetryable: true,
        reason:
          "This email cannot be retried — it contained a one-time link or content that is no longer available.",
      };
    }
    template = await rebuildTemplate(log);
    if (!template) {
      return {
        ok: false,
        notRetryable: true,
        reason: "This email cannot be retried — its original record is no longer available.",
      };
    }
  }

  const admin = createSupabaseAdminClient();
  const result = await sendEmail({
    to: log.recipient,
    type: log.type,
    subject: template.subject,
    html: template.html,
    text: template.text,
    skipLog: true,
  });

  if (result.ok) {
    await admin
      .from("email_logs")
      .update({ status: "sent", resend_id: result.id ?? null, error: null })
      .eq("id", log.id);
    return { ok: true };
  }

  await admin.from("email_logs").update({ error: result.error ?? "Unknown error" }).eq("id", log.id);
  return { ok: false, error: result.error };
}
