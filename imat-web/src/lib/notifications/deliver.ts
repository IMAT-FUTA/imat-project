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
// Pass inAppForAllActive to still insert the in-app row for every active
// candidate; email and push stay preference-gated.
// Pass deferEmail to skip the per-notification email (the in-app row is
// still created and push still fires); a later digest run picks the row
// up by its null email_sent_at and emails it in a batch. Use it only for
// high-volume events where one email per notification would spam the
// reviewer (e.g. new applications, batched into an hourly digest).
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

/** Active candidates for the in-app row, ignoring notification preferences (the actor is still excluded). */
async function loadActiveRecipients(
  candidateIds: string[],
  actorId: string | null,
): Promise<RecipientRow[]> {
  const unique = [...new Set(candidateIds.filter(Boolean))].filter((id) => id !== actorId);
  if (unique.length === 0) return [];

  const supabase = createSupabaseAdminClient();
  const { data, error } = await supabase
    .from("users")
    .select("id, email")
    .in("id", unique)
    .eq("status", "active");

  if (error) {
    console.warn("Notification delivery: unable to load in-app recipients.", error);
    return [];
  }
  return (data ?? []) as RecipientRow[];
}

export async function deliverNotification(input: {
  recipientIds: string[];
  /** The member who triggered this; excluded from recipients. Null for system-triggered events with no signed-in actor (e.g. a public application). */
  actorId: string | null;
  type: NotificationType;
  event: NotificationEvent;
  title: string;
  body: string;
  href: string;
  /** Dedupe tag for the browser push (e.g. defect-DEF-XXXX). */
  tag?: string;
  /**
   * Insert the in-app row for every active candidate even when they turned
   * this event off. Email and push still follow each recipient's own
   * preferences. Use it only for events the recipient must see in the bell
   * (e.g. a new application waiting for review) — never for bulk or noisy
   * events.
   */
  inAppForAllActive?: boolean;
  /**
   * Skip the immediate email for this notification; the in-app row is
   * still created (with email_sent_at left null) and push still fires.
   * A digest job later emails all rows still awaiting email in one
   * summary. Default false — every existing caller keeps its immediate
   * email.
   */
  deferEmail?: boolean;
}): Promise<DeliverResult> {
  const counts: DeliverResult = { inserted: 0, emailed: 0, pushed: 0, error: null };

  try {
    // Email/push recipients: only those who want this event.
    const recipients = await loadNotifiableUsers(input.recipientIds, input.event, input.actorId);

    // In-app recipients: the same preference-filtered list — unless the
    // caller asked for the bell row for every active candidate (a new
    // application must light up the reviewer's bell even if they never
    // switched notifications on).
    let inAppRecipients = recipients;
    if (input.inAppForAllActive) {
      inAppRecipients = await loadActiveRecipients(input.recipientIds, input.actorId);
    }
    if (inAppRecipients.length === 0) return counts;

    const supabase = createSupabaseAdminClient();
    const rows = inAppRecipients.map((recipient) => ({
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

    // Deferred email: the hourly digest picks these rows up (they still
    // have email_sent_at null) and emails one summary per reviewer, so
    // a flood of applications never means one email per application.
    if (!input.deferEmail) {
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
