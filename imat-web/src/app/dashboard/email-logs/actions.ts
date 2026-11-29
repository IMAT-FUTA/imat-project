"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createSupabaseClient } from "@/lib/supabase/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { checkRetryable, retryFailedLog } from "@/lib/emailRetry";

async function requireOwnerOrAdmin() {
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

  // Same gate as the mail-log page itself: owner/admin only.
  if (!profile || !["owner", "admin"].includes(profile.role)) {
    redirect("/dashboard/email-logs");
  }
}

export async function retryEmailLog(formData: FormData) {
  const logId = String(formData.get("log_id") ?? "").trim();
  if (!logId) return;

  await requireOwnerOrAdmin();

  const admin = createSupabaseAdminClient();
  const { data: log } = await admin
    .from("email_logs")
    .select("id, type, recipient, subject, body_html, body_text")
    .eq("id", logId)
    .eq("status", "failed")
    .maybeSingle();

  // A non-retryable or already-sent row just reloads the page unchanged.
  if (log) {
    try {
      const result = await retryFailedLog(log);
      if (!result.ok && !result.notRetryable) {
        console.warn("Mail-log retry failed.", result.error);
      }
    } catch (error) {
      console.warn("Mail-log retry failed.", error);
    }
  }

  revalidatePath("/dashboard/email-logs");
  redirect("/dashboard/email-logs");
}

// Retry every failed row that can be retried, one by one. Non-retryable
// rows are left untouched; a row that fails again keeps its refreshed
// error, so nothing is silently lost.
export async function retryAllFailedEmails() {
  await requireOwnerOrAdmin();

  const admin = createSupabaseAdminClient();
  const { data: failed } = await admin
    .from("email_logs")
    .select("id, type, recipient, subject, body_html, body_text")
    .eq("status", "failed");

  for (const log of (failed ?? []) as Array<{
    id: string;
    type: string;
    recipient: string;
    subject: string;
    body_html: string | null;
    body_text: string | null;
  }>) {
    try {
      const check = await checkRetryable(log);
      if (!check.retryable) continue;
      const result = await retryFailedLog(log);
      if (!result.ok && !result.notRetryable) {
        console.warn("Mail-log retry-all failed for one row.", log.id, result.error);
      }
    } catch (error) {
      console.warn("Mail-log retry-all failed for one row.", log.id, error);
    }
  }

  revalidatePath("/dashboard/email-logs");
  redirect("/dashboard/email-logs");
}
