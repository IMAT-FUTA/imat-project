// Application emails for IMAT, sent via the Resend REST API.
// Supabase email is NOT used for these flows — no Supabase Auth email
// templates, no magic links. Only RESEND_API_KEY / EMAIL_FROM are needed.

const RESEND_API_URL = "https://api.resend.com/emails";
const DEFAULT_FROM = "noreply@imat.codeflowx.dev";
const SITE_URL =
  process.env.NEXT_PUBLIC_SITE_URL || "https://imat-futa.vercel.app";

export type SendEmailInput = {
  to: string;
  subject: string;
  html: string;
  text?: string;
  /** Log category for the Mail Log (e.g. "acceptance", "announcement"). Defaults to "general". */
  type?: string;
  /**
   * Skip writing a new Mail Log row. Used by the mail-log retry action,
   * which updates the original failed row instead of logging a duplicate.
   */
  skipLog?: boolean;
};

export type SendEmailResult = { ok: boolean; error?: string; id?: string };

export type EmailTemplate = {
  subject: string;
  html: string;
  text: string;
};

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function wrapEmail(title: string, bodyHtml: string): string {
  return `<div style="font-family: Arial, Helvetica, sans-serif; color: #1a1a1a; line-height: 1.6; max-width: 560px; margin: 0 auto; background: #ffffff;">
  <div style="background: #0f5132; color: #ffffff; padding: 20px 24px; border-radius: 8px 8px 0 0;">
    <div style="font-size: 20px; font-weight: bold; letter-spacing: 0.5px;">IMAT</div>
    <div style="font-size: 13px; opacity: 0.85;">Infrastructure Maintenance Awareness Team &middot; FUTA</div>
  </div>
  <div style="padding: 24px; border: 1px solid #e5e5e5; border-top: none; border-radius: 0 0 8px 8px;">
    <h2 style="color: #0f5132; margin-top: 0;">${title}</h2>
    ${bodyHtml}
  </div>
  <p style="color: #888; font-size: 12px; text-align: center; margin-top: 16px;">IMAT &mdash; Infrastructure Maintenance Awareness Team, FUTA<br />This email was sent from noreply@imat.codeflowx.dev. Please do not reply to it.</p>
</div>`;
}

function buttonHtml(label: string, url: string): string {
  return `<p style="margin: 24px 0;"><a href="${escapeHtml(url)}" style="display: inline-block; background: #0f5132; color: #ffffff; text-decoration: none; font-weight: bold; padding: 12px 24px; border-radius: 6px;">${label}</a></p>`;
}

/**
 * Record one sent (or failed) email in the Mail Log (public.email_logs),
 * read by owners/admins at /dashboard/email-logs. Best-effort by design:
 * it must never throw, so a logging failure can never fail the mail itself.
 * Writes go through the service-role admin client, which bypasses RLS
 * (there is no INSERT policy on email_logs, same as contact_messages).
 */
async function logEmailSend(entry: {
  type: string;
  recipient: string;
  subject: string;
  status: "sent" | "failed";
  resendId?: string;
  error?: string;
  bodyHtml?: string;
  bodyText?: string;
}): Promise<void> {
  try {
    const { createSupabaseAdminClient } = await import("@/lib/supabase/admin");
    const admin = createSupabaseAdminClient();
    const { error } = await admin.from("email_logs").insert({
      type: entry.type,
      recipient: entry.recipient,
      subject: entry.subject,
      status: entry.status,
      resend_id: entry.resendId ?? null,
      error: entry.error ?? null,
      body_html: entry.bodyHtml ?? null,
      body_text: entry.bodyText ?? null,
    });
    if (error) {
      console.warn("Failed to write email log.", error);
    }
  } catch (err) {
    console.warn("Failed to write email log.", err);
  }
}

/**
 * Send a single email through Resend. Returns { ok: false } instead of
 * throwing when the API key is missing or the request fails, so callers can
 * surface the failure without crashing the request. Every outcome is
 * recorded in the Mail Log (best-effort; logging never fails the send).
 */
export async function sendEmail({ to, subject, html, text, type, skipLog }: SendEmailInput): Promise<SendEmailResult> {
  const logType = type || "general";
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) {
    const error = "RESEND_API_KEY not configured";
    if (!skipLog) {
      await logEmailSend({ type: logType, recipient: to, subject, status: "failed", error, bodyHtml: html, bodyText: text });
    }
    return { ok: false, error };
  }

  const from = process.env.EMAIL_FROM || DEFAULT_FROM;

  try {
    const res = await fetch(RESEND_API_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ from, to, subject, html, text }),
    });

    if (!res.ok) {
      const detail = await res.text().catch(() => "");
      const error = `Resend request failed (${res.status})${detail ? `: ${detail}` : ""}`;
      if (!skipLog) {
        await logEmailSend({ type: logType, recipient: to, subject, status: "failed", error, bodyHtml: html, bodyText: text });
      }
      return { ok: false, error };
    }

    const data = await res.json().catch(() => ({}));
    const resendId = typeof data?.id === "string" ? data.id : undefined;
    if (!skipLog) {
      await logEmailSend({ type: logType, recipient: to, subject, status: "sent", resendId, bodyHtml: html, bodyText: text });
    }
    return { ok: true, id: resendId };
  } catch (err) {
    const error = err instanceof Error ? err.message : "Unknown email send error";
    if (!skipLog) {
      await logEmailSend({ type: logType, recipient: to, subject, status: "failed", error, bodyHtml: html, bodyText: text });
    }
    return { ok: false, error };
  }
}

export function passwordResetEmail(name: string, resetLink: string): EmailTemplate {
  const subject = "Reset your IMAT password";
  const html = wrapEmail(
    "Reset your password",
    `<p>Hi ${escapeHtml(name)},</p>
<p>We received a request to reset the password for your IMAT account. Use the button below to choose a new password:</p>
${buttonHtml("Reset your password", resetLink)}
<p style="color: #666; font-size: 13px;">If the button does not work, copy and paste this link into your browser:<br /><a href="${escapeHtml(resetLink)}">${escapeHtml(resetLink)}</a></p>
<p>If you did not request a password reset, you can safely ignore this email — your password will not change.</p>
<p>Best regards,<br />IMAT Team</p>`
  );
  const text = `Hi ${name},\n\nWe received a request to reset the password for your IMAT account. Use this link to choose a new password:\n${resetLink}\n\nIf you did not request a password reset, you can safely ignore this email — your password will not change.\n\nBest regards,\nIMAT Team`;
  return { subject, html, text };
}

export function announcementEmail(opts: {
  authorName: string;
  title: string;
  excerpt: string;
  url: string;
  video?: { watchUrl: string; thumbnailUrl: string | null } | null;
}): EmailTemplate {
  const subject = `IMAT News: ${opts.title}`;
  // Emails cannot embed a player: a video shows as a linked thumbnail
  // (YouTube) or a play button (Vimeo).
  const videoHtml = opts.video
    ? opts.video.thumbnailUrl
      ? `<a href="${escapeHtml(opts.video.watchUrl)}"><img src="${escapeHtml(opts.video.thumbnailUrl)}" alt="Watch the video" style="width: 100%; border-radius: 8px; margin-bottom: 16px;" /></a>`
      : `<p style="text-align: center;"><a href="${escapeHtml(opts.video.watchUrl)}" style="display: inline-block; background: #111820; color: #ffffff; padding: 12px 20px; border-radius: 8px; text-decoration: none; font-weight: bold;">▶ Watch the video</a></p>`
    : "";
  const videoText = opts.video ? `\n\nWatch the video: ${opts.video.watchUrl}` : "";
  const html = wrapEmail(
    opts.title,
    `<p style="color: #666; font-size: 13px;">Published by ${escapeHtml(opts.authorName)} &middot; IMAT Newsroom</p>
<p>${escapeHtml(opts.excerpt)}</p>
${videoHtml}
${buttonHtml("Read the full post", opts.url)}
<p style="color: #666; font-size: 13px;">If the button does not work, copy and paste this link into your browser:<br /><a href="${escapeHtml(opts.url)}">${escapeHtml(opts.url)}</a></p>`
  );
  const text = `${opts.title}\nPublished by ${opts.authorName} · IMAT Newsroom\n\n${opts.excerpt}${videoText}\n\nRead the full post: ${opts.url}`;
  return { subject, html, text };
}

/**
 * Generic notification email: one per in-app notification row for defect
 * updates and approval decisions/requests (the announcement email has its
 * own richer template). Same branded wrapper, same "do not reply" footer.
 */
export function notificationEmail(opts: {
  title: string;
  body: string;
  url: string;
}): EmailTemplate {
  const subject = `IMAT: ${opts.title}`;
  const html = wrapEmail(
    opts.title,
    `<p>${escapeHtml(opts.body)}</p>
${buttonHtml("View in IMAT", opts.url)}
<p style="color: #666; font-size: 13px;">If the button does not work, copy and paste this link into your browser:<br /><a href="${escapeHtml(opts.url)}">${escapeHtml(opts.url)}</a></p>
<p style="color: #666; font-size: 13px;">You are getting this because alerts are on for this kind of update. Change what you are notified about in Profile Settings &gt; Notification preferences.</p>`
  );
  const text = `${opts.title}\n\n${opts.body}\n\nView in IMAT: ${opts.url}\n\nYou are getting this because alerts are on for this kind of update. Change what you are notified about in Profile Settings > Notification preferences.`;
  return { subject, html, text };
}

/**
 * Status update for a public reporter: the address they left on the report
 * gets a short note when the defect's status changes, with "fixed" wording
 * on resolution. Short and plain — the reporter is a member of the public,
 * not a member of the team.
 */
export function defectStatusEmail(opts: {
  defectId: string;
  title: string;
  statusLabel: string;
  resolved: boolean;
  url: string;
  name?: string;
}): EmailTemplate {
  const subject = opts.resolved
    ? `Good news — your report ${opts.defectId} has been fixed`
    : `Update on your report ${opts.defectId}: ${opts.statusLabel}`;
  const greeting = opts.name ? `<p>Hi ${escapeHtml(opts.name)},</p>` : "";
  const greetingText = opts.name ? `Hi ${opts.name},\n\n` : "";
  const newsHtml = opts.resolved
    ? `<p>Good news — the issue you reported has been fixed.</p>`
    : `<p>There is an update on the issue you reported.</p>`;
  const newsText = opts.resolved
    ? "Good news — the issue you reported has been fixed."
    : "There is an update on the issue you reported.";
  const html = wrapEmail(
    opts.resolved ? "Your report has been fixed" : "Update on your report",
    `${greeting}${newsHtml}
<p><strong>${escapeHtml(opts.title)}</strong><br />Tracking ID: ${escapeHtml(opts.defectId)}<br />Status: ${escapeHtml(opts.statusLabel)}</p>
${buttonHtml("View your report", opts.url)}
<p style="color: #666; font-size: 13px;">If the button does not work, copy and paste this link into your browser:<br /><a href="${escapeHtml(opts.url)}">${escapeHtml(opts.url)}</a></p>
<p>Thank you for helping keep FUTA's campus in good shape.</p>
<p>Best regards,<br />IMAT Team</p>`
  );
  const text = `${greetingText}${newsText}\n\n${opts.title}\nTracking ID: ${opts.defectId}\nStatus: ${opts.statusLabel}\n\nView your report: ${opts.url}\n\nThank you for helping keep FUTA's campus in good shape.\n\nBest regards,\nIMAT Team`;
  return { subject, html, text };
}

export function applicationReceivedEmail(name: string, reference = ""): EmailTemplate {
  const subject = "IMAT application received";
  const referenceHtml = reference
    ? `<p>Your reference number is <strong>${escapeHtml(reference)}</strong> — keep it safe. You will need it to check your application status.</p>`
    : "";
  const referenceText = reference
    ? `\n\nYour reference number is ${reference} — keep it safe. You will need it to check your application status.`
    : "";
  const html = wrapEmail(
    "Application received",
    `<p>Hi ${escapeHtml(name)},</p>
<p>Thank you for applying to join IMAT (Infrastructure Maintenance Awareness Team), FUTA.</p>
${referenceHtml}
<p>We have received your application and it is now under review. We will contact you at this email address once a decision has been made.</p>
<p>Best regards,<br />IMAT Team</p>`
  );
  const text = `Hi ${name},\n\nThank you for applying to join IMAT (Infrastructure Maintenance Awareness Team), FUTA.${referenceText}\n\nWe have received your application and it is now under review. We will contact you at this email address once a decision has been made.\n\nBest regards,\nIMAT Team`;
  return { subject, html, text };
}

export function contactReceivedEmail(name: string, subject: string): EmailTemplate {
  const emailSubject = "We received your message — IMAT";
  const html = wrapEmail(
    "Message received",
    `<p>Hi ${escapeHtml(name)},</p>
<p>Thank you for contacting IMAT (Infrastructure Maintenance Awareness Team), FUTA.</p>
<p>We have received your message about “${escapeHtml(subject)}”. Our team will read it and get back to you at this email address.</p>
<p>Best regards,<br />IMAT Team</p>`
  );
  const text = `Hi ${name},\n\nThank you for contacting IMAT (Infrastructure Maintenance Awareness Team), FUTA.\n\nWe have received your message about "${subject}". Our team will read it and get back to you at this email address.\n\nBest regards,\nIMAT Team`;
  return { subject: emailSubject, html, text };
}

export function contactReplyEmail(name: string, subject: string, reply: string): EmailTemplate {
  const emailSubject = `Re: ${subject}`;
  const html = wrapEmail(
    "Reply from IMAT",
    `<p>Hi ${escapeHtml(name)},</p>
<p>Thank you for contacting IMAT (Infrastructure Maintenance Awareness Team), FUTA. Here is our reply to your message about “${escapeHtml(subject)}”:</p>
<blockquote style="border-left: 3px solid #0f5132; margin: 16px 0; padding: 8px 16px; background: #f6f6f6; white-space: pre-wrap;">${escapeHtml(reply)}</blockquote>
<p>If you have anything else to add, just reply to this email or send a new message through the contact form on our website.</p>
<p>Best regards,<br />IMAT Team</p>`
  );
  const text = `Hi ${name},\n\nThank you for contacting IMAT (Infrastructure Maintenance Awareness Team), FUTA. Here is our reply to your message about "${subject}":\n\n${reply}\n\nIf you have anything else to add, just reply to this email or send a new message through the contact form on our website.\n\nBest regards,\nIMAT Team`;
  return { subject: emailSubject, html, text };
}

export function acceptanceEmail(
  name: string,
  inviteLink: string,
  options?: { roleLabel?: string; roleDiffers?: boolean }
): EmailTemplate {
  const subject = "Welcome to IMAT — your application was accepted";
  const roleLabel = options?.roleLabel;
  const roleHtml = roleLabel
    ? `<p>You have been accepted as <strong>${escapeHtml(roleLabel)}</strong>.</p>`
    : "";
  const differsHtml =
    options?.roleDiffers && roleLabel
      ? `<p>This role was not one of the positions you applied for. If you wish to accept it and work with IMAT in this role, set your password below and log in to the app — setting your password confirms your acceptance. If you would rather not take up this role, just leave the link unused; nothing is confirmed until you set your password.</p>`
      : "";
  const roleText = roleLabel ? `\nYou have been accepted as ${roleLabel}.\n` : "";
  const differsText =
    options?.roleDiffers && roleLabel
      ? `\nThis role was not one of the positions you applied for. If you wish to accept it and work with IMAT in this role, set your password using the link below and log in to the app — setting your password confirms your acceptance. If you would rather not take up this role, just leave the link unused; nothing is confirmed until you set your password.\n`
      : "";
  const html = wrapEmail(
    "Welcome to IMAT",
    `<p>Hi ${escapeHtml(name)},</p>
<p>Good news — your application to join IMAT (Infrastructure Maintenance Awareness Team), FUTA, has been accepted.</p>${roleHtml}${differsHtml}
<p>To finish setting up your account, set your password using the button below:</p>
${buttonHtml("Set your password", inviteLink)}
<p>This link is valid for 24 hours. If it expires before you use it, request a new one here: <a href="${SITE_URL}/auth/resend-invite">${SITE_URL}/auth/resend-invite</a></p>
<p style="color: #666; font-size: 13px;">If the button does not work, copy and paste this link into your browser:<br /><a href="${escapeHtml(inviteLink)}">${escapeHtml(inviteLink)}</a></p>
<p>We look forward to working with you.</p>
<p>Best regards,<br />IMAT Team</p>`
  );
  const text = `Hi ${name},\n\nGood news — your application to join IMAT (Infrastructure Maintenance Awareness Team), FUTA, has been accepted.\n${roleText}${differsText}\nTo finish setting up your account, set your password using this link:\n${inviteLink}\n\nThis link is valid for 24 hours. If it expires before you use it, request a new one here:\n${SITE_URL}/auth/resend-invite\n\nWe look forward to working with you.\n\nBest regards,\nIMAT Team`;
  return { subject, html, text };
}

export function rejectionEmail(name: string, notes?: string): EmailTemplate {
  const subject = "Update on your IMAT application";
  const notesHtml = notes ? `<p>Reviewer notes: ${escapeHtml(notes)}</p>` : "";
  const notesText = notes ? `\nReviewer notes: ${notes}\n` : "";
  const html = wrapEmail(
    "Update on your application",
    `<p>Hi ${escapeHtml(name)},</p>
<p>Thank you for applying to join IMAT (Infrastructure Maintenance Awareness Team), FUTA.</p>
<p>After careful review, we are unable to offer you a place in this intake cycle. We appreciate the time and effort you put into your application and encourage you to apply again in a future cycle.</p>${notesHtml}
<p>Best regards,<br />IMAT Team</p>`
  );
  const text = `Hi ${name},\n\nThank you for applying to join IMAT (Infrastructure Maintenance Awareness Team), FUTA.\n\nAfter careful review, we are unable to offer you a place in this intake cycle. We appreciate the time and effort you put into your application and encourage you to apply again in a future cycle.${notesText}\nBest regards,\nIMAT Team`;
  return { subject, html, text };
}
