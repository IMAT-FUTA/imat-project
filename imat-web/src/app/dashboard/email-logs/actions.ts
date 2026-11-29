"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createSupabaseClient } from "@/lib/supabase/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { retryFailedLog } from "@/lib/emailRetry";

export async function retryEmailLog(formData: FormData) {
  const logId = String(formData.get("log_id") ?? "").trim();
  if (!logId) return;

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
