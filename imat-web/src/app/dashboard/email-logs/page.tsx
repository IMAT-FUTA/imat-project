import { redirect } from "next/navigation";
import { Suspense } from "react";
import Link from "next/link";
import { createSupabaseClient } from "@/lib/supabase/server";
import { Breadcrumbs } from "@/components/layout/Breadcrumbs";
import { checkRetryable } from "@/lib/emailRetry";
import EmailLogList, { type EmailLogRow } from "./EmailLogList";

export const dynamic = "force-dynamic";

export default async function DashboardEmailLogsPage() {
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

  if (!profile || !["owner", "admin"].includes(profile.role)) {
    return (
      <div className="mx-auto max-w-2xl animate-in fade-in duration-500 pb-20">
        <Breadcrumbs className="mb-8" />
        <div className="glass-panel rounded-xl p-8 text-center">
          <h1 className="text-xl font-bold text-textDefault">Access denied</h1>
          <p className="mt-2 text-sm text-text2">
            Only the owner and admins can view the mail log.
          </p>
          <Link href="/dashboard" className="mt-4 inline-block rounded-lg border border-primary bg-primary/10 px-4 py-2 text-sm font-semibold text-primary hover:bg-primary/15">
            Back to the dashboard
          </Link>
        </div>
      </div>
    );
  }

  const { data, error } = await supabase
    .from("email_logs")
    .select("id, type, recipient, subject, status, resend_id, error, created_at, body_html, body_text")
    .order("created_at", { ascending: false })
    .limit(500);

  if (error) {
    console.warn("Failed to load email logs.", error);
  }

  // Failed rows get a retryable flag (checked server-side so the body
  // never leaves the server). Sent rows never need one.
  const logs: EmailLogRow[] = [];
  for (const row of (data ?? []) as unknown as (EmailLogRow & {
    body_html: string | null;
    body_text: string | null;
  })[]) {
    const { body_html, body_text, ...log } = row;
    if (row.status === "failed") {
      const check = await checkRetryable({
        id: row.id,
        type: row.type,
        recipient: row.recipient,
        subject: row.subject,
        body_html,
        body_text,
      });
      logs.push({ ...log, retryable: check.retryable, retryReason: check.reason ?? null });
    } else {
      logs.push(log);
    }
  }

  return (
    <div className="mx-auto max-w-6xl animate-in fade-in duration-500 px-4 pb-16 pt-4 sm:px-6 sm:pt-6">
      <Breadcrumbs className="mb-3 sm:mb-8" />

      <div className="mb-3 sm:mb-6">
        <h1 className="text-2xl md:text-3xl font-bold text-textDefault mb-2">Mail log</h1>
        <p className="hidden text-text2 max-w-2xl sm:block">
          Every email the site has sent via Resend, newest first.
        </p>
      </div>

      {error ? (
        <div className="glass-panel rounded-xl border border-soft p-12 text-center text-text3">
          Could not load the mail log. Please try again later.
        </div>
      ) : (
        <Suspense fallback={<div className="p-12 text-center text-text3 font-mono">Loading mail log...</div>}>
          <EmailLogList logs={logs} />
        </Suspense>
      )}

      {logs.length >= 500 && (
        <p className="mt-6 text-xs text-text3">
          Showing the newest 500 entries.
        </p>
      )}
    </div>
  );
}
