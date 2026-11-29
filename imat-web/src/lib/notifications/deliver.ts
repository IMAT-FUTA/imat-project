import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { notificationEmail, sendEmail } from "@/lib/email";
import { sendPushNotifications } from "@/lib/push/server";

// Shared notification delivery for defect updates and approval
// decisions/requests — the same three channels the announcement publish
// path already has (in-app + email + push), in one place.
//
// The caller passes candidate recipient ids; this module applies the
// preference rules, so a user who turned an event type off gets nothing
// on any channel:
//   1. master switch users.notifications_enabled must be true, and
//   2. the per-event toggle for this event must be true.
// The actor never notifies themself. Delivery never throws: every
// failure is logged and returned as counts, so a notification problem
// can never fail the action that triggered it (status change, decision).

export type NotificationEvent = "news" | "defects" | "approvals";

export const NOTIFY_COLUMN: Record<NotificationEvent, string> = {
  news: "notify_news",
  defects: "notify_defects",
  approvals: "notify_approvals",
};

export type NotificationType = "news_update" | "system" | "defect_update" | "approval";

export type DeliverResult = {
  inserted: number;
  emailed: number;
  pushed: number;
  error: string | null;
};

type RecipientRow = {
  id: string;
  email: string | null;
};

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || "https://imat-futa.vercel.app";

/** Users who want this event: active, alerts on, event toggle on, not the actor. */
export async function loadNotifiableUsers(
  candidateIds: string[],
  event: NotificationEvent,
  actorId?: string | null,
): Promise<RecipientRow[]> {
  const unique = [...new Set(candidateIds.filter(Boolean))].filter((id) => id !== actorId);
  if (unique.length === 0) return [];

  const supabase = createSupabaseAdminClient();
  const { data, error } = await supabase
    .from("users")
    .select("id, email")
    .in("id", unique)
    .eq("status", "active")
    .eq("notifications_enabled", true)
    .eq(NOTIFY_COLUMN[event], true);

  if (error) {
    console.warn("Notification delivery: unable to load recipients.", error);
    return [];
  }
  return (data ?? []) as RecipientRow[];
}

export async function deliverNotification(input: {
  recipientIds: string[];
  actorId: string;
  type: NotificationType;
  event: NotificationEvent;
  title: string;
  body: string;
  href: string;
  /** Dedupe tag for the browser push (e.g. defect-DEF-XXXX). */
  tag?: string;
}): Promise<DeliverResult> {
  const counts: DeliverResult = { inserted: 0, emailed: 0, pushed: 0, error: null };

  try {
    const recipients = await loadNotifiableUsers(input.recipientIds, input.event, input.actorId);
    if (recipients.length === 0) return counts;

    const supabase = createSupabaseAdminClient();
    const rows = recipients.map((recipient) => ({
      recipient_id: recipient.id,
      created_by: input.actorId,
      announcement_id: null,
      type: input.type,
      title: input.title,
      body: input.body,
      href: input.href,
    }));

    const { data: inserted, error: insertError } = await supabase
      .from("notifications")
      .insert(rows)
      .select("id, recipient_id");

    if (insertError) {
      console.warn("Notification delivery: insert failed.", insertError);
      return { ...counts, error: insertError.message };
    }

    counts.inserted = inserted?.length ?? 0;

    const emailByRecipient = new Map(recipients.map((r) => [r.id, r.email]));
    const url = `${SITE_URL}${input.href}`;
    const template = notificationEmail({ title: input.title, body: input.body, url });

    for (const row of (inserted ?? []) as { id: string; recipient_id: string }[]) {
      const email = emailByRecipient.get(row.recipient_id);
      if (!email) continue;

      const result = await sendEmail({
        to: email,
        type: "notification",
        subject: template.subject,
        html: template.html,
        text: template.text,
      });

      if (!result.ok) {
        console.warn("Notification delivery: email failed.", { notificationId: row.id, error: result.error });
        continue;
      }

      const { error: markError } = await supabase
        .from("notifications")
        .update({ email_sent_at: new Date().toISOString() })
        .eq("id", row.id);

      if (markError) {
        console.warn("Notification delivery: email sent but row not marked.", { notificationId: row.id, error: markError });
        continue;
      }

      counts.emailed += 1;
    }

    try {
      const push = await sendPushNotifications({
        title: input.title,
        body: input.body,
        href: input.href,
        userIds: recipients.map((r) => r.id),
        tag: input.tag,
      });
      counts.pushed = push.sent;
    } catch (error) {
      // Push is best-effort on top of in-app + email: an unconfigured
      // VAPID key or a dead endpoint must not fail the delivery.
      console.warn("Notification delivery: push failed.", error);
    }

    return counts;
  } catch (error) {
    console.warn("Notification delivery: unexpected error.", error);
    return { ...counts, error: error instanceof Error ? error.message : "Notification delivery failed." };
  }
}
