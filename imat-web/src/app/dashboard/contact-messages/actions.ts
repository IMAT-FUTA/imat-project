"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createSupabaseClient } from "@/lib/supabase/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { contactReplyEmail, sendEmail } from "@/lib/email";
import { sanitizeMultilineText } from "@/lib/inputSanitizer";
import { enforceRateLimit } from "@/lib/serverRateLimit";

type MemberSession = {
  id: string;
  role: string;
};

async function requireMember(): Promise<MemberSession | null> {
  const supabase = await createSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) return null;

  const { data: profile } = await supabase
    .from("users")
    .select("id, role")
    .eq("id", user.id)
    .single();

  return profile ?? null;
}

/**
 * Send a reply to a contact message from inside the app (owner/admin
 * only). The reply goes out via Resend with the branded template and is
 * stored on the message so the inbox shows what was sent. Returns a
 * result instead of redirecting so the inbox can toast the outcome.
 * The reply is only stored when the email actually went out.
 */
export async function sendContactReply(formData: FormData): Promise<{
  ok: boolean;
  error?: string;
}> {
  const messageId = String(formData.get("message_id") ?? "").trim();
  const rawReply = String(formData.get("reply") ?? "");
  if (!messageId) return { ok: false, error: "Message not found." };

  const member = await requireMember();
  if (!member) return { ok: false, error: "Please sign in again." };
  if (!["owner", "admin"].includes(member.role)) {
    return { ok: false, error: "Only the owner and admins can reply." };
  }

  const reply = sanitizeMultilineText(rawReply, 2000).trim();
  if (reply.length < 2) {
    return { ok: false, error: "Write a reply first." };
  }

  const limit = await enforceRateLimit(`contact-reply:${member.id}`, 10, 60_000);
  if (!limit.allowed) {
    return { ok: false, error: `Too many replies. Try again in ${limit.retryAfterSeconds}s.` };
  }

  const admin = createSupabaseAdminClient();
  const { data: message, error: loadError } = await admin
    .from("contact_messages")
    .select("id, name, email, subject")
    .eq("id", messageId)
    .single();

  if (loadError || !message) {
    return { ok: false, error: "Message not found." };
  }

  const result = await sendEmail({
    to: message.email,
    type: "contact_reply",
    ...contactReplyEmail(message.name, message.subject, reply),
  });

  if (!result.ok) {
    console.warn("Failed to send contact reply.", result.error);
    return { ok: false, error: "The reply could not be sent. Please try again." };
  }

  const { error: saveError } = await admin
    .from("contact_messages")
    .update({
      reply_text: reply,
      replied_at: new Date().toISOString(),
      replied_by: member.id,
      is_read: true,
    })
    .eq("id", messageId);

  if (saveError) {
    console.warn("Reply sent but could not be saved on the message.", saveError);
  }

  revalidatePath("/dashboard/contact-messages");
  return { ok: true };
}

async function setResolved(messageId: string, resolved: boolean) {
  if (!messageId) return;

  const member = await requireMember();
  if (!member) {
    redirect("/login");
  }

  // Same permission as mark read: any member can resolve or reopen.
  // No UPDATE policy exists on contact_messages, so the update runs
  // through the service-role client after the session check above.
  try {
    const admin = createSupabaseAdminClient();
    const { error } = await admin
      .from("contact_messages")
      .update(
        resolved
          ? {
              is_resolved: true,
              resolved_at: new Date().toISOString(),
              resolved_by: member.id,
            }
          : { is_resolved: false, resolved_at: null, resolved_by: null },
      )
      .eq("id", messageId);

    if (error) {
      console.warn("Failed to update contact message resolved state.", error);
    }
  } catch (error) {
    console.warn("Failed to update contact message resolved state.", error);
  }

  revalidatePath("/dashboard/contact-messages");
  redirect("/dashboard/contact-messages");
}

export async function markMessageAsResolved(formData: FormData) {
  await setResolved(String(formData.get("message_id") ?? "").trim(), true);
}

export async function markMessageAsUnresolved(formData: FormData) {
  await setResolved(String(formData.get("message_id") ?? "").trim(), false);
}

export async function markMessageAsRead(formData: FormData) {
  const messageId = String(formData.get("message_id") ?? "").trim();
  if (!messageId) return;

  const supabase = await createSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login");
  }

  const { data: profile } = await supabase
    .from("users")
    .select("id")
    .eq("id", user.id)
    .single();

  if (!profile) {
    redirect("/dashboard");
  }

  // No UPDATE policy exists on contact_messages, so the update runs
  // through the service-role client after the session check above.
  try {
    const admin = createSupabaseAdminClient();
    const { error } = await admin
      .from("contact_messages")
      .update({ is_read: true })
      .eq("id", messageId);

    if (error) {
      console.warn("Failed to mark contact message as read.", error);
    }
  } catch (error) {
    console.warn("Failed to mark contact message as read.", error);
  }

  revalidatePath("/dashboard/contact-messages");
  redirect("/dashboard/contact-messages");
}

export async function markMessageAsUnread(formData: FormData) {
  const messageId = String(formData.get("message_id") ?? "").trim();
  if (!messageId) return;

  const supabase = await createSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login");
  }

  const { data: profile } = await supabase
    .from("users")
    .select("id")
    .eq("id", user.id)
    .single();

  if (!profile) {
    redirect("/dashboard");
  }

  // Same service-role path as markMessageAsRead — no UPDATE policy exists
  // on contact_messages for the user client.
  try {
    const admin = createSupabaseAdminClient();
    const { error } = await admin
      .from("contact_messages")
      .update({ is_read: false })
      .eq("id", messageId);

    if (error) {
      console.warn("Failed to mark contact message as unread.", error);
    }
  } catch (error) {
    console.warn("Failed to mark contact message as unread.", error);
  }

  revalidatePath("/dashboard/contact-messages");
  redirect("/dashboard/contact-messages");
}

export async function deleteMessage(formData: FormData) {
  const messageId = String(formData.get("message_id") ?? "").trim();
  if (!messageId) return;

  const supabase = await createSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login");
  }

  const { data: profile } = await supabase
    .from("users")
    .select("role")
    .eq("id", user.id)
    .single();

  // Only the owner may delete contact messages. Anyone else is sent back
  // without deleting anything.
  if (!profile || profile.role !== "owner") {
    redirect("/dashboard/contact-messages");
  }

  try {
    const admin = createSupabaseAdminClient();
    const { error } = await admin
      .from("contact_messages")
      .delete()
      .eq("id", messageId);

    if (error) {
      console.warn("Failed to delete contact message.", error);
    }
  } catch (error) {
    console.warn("Failed to delete contact message.", error);
  }

  revalidatePath("/dashboard/contact-messages");
  redirect("/dashboard/contact-messages");
}
