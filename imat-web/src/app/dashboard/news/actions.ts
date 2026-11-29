"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createSupabaseClient } from "@/lib/supabase/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { canApproveContent } from "@/lib/access";
import { logActivityEvent } from "@/lib/activity/logEvent";
import { notifyApproversOfSubmission, runPublishSideEffects } from "@/lib/announcements/notify";
import { approvePendingItem, rejectPendingItem, requireApprover } from "@/lib/approvals/decide";

/**
 * Approval workflow for broadcasts (server actions — the enforcement point).
 *
 * Allowed transitions:
 *   draft -> pending_approval   (author, or an approver on their behalf)
 *   pending_approval -> published (owner/admin only; runs the publish fan-out)
 *   pending_approval -> draft   (owner/admin only, with a review note)
 * Direct publish stays owner/admin only. Buttons alone never enforce this.
 */

type AnnouncementRow = {
  id: string;
  slug: string | null;
  title: string;
  status: "draft" | "pending_approval" | "published" | null;
  author_id: string | null;
  visibility: "public" | "members_only";
};

async function loadAnnouncement(id: string): Promise<AnnouncementRow | null> {
  const admin = createSupabaseAdminClient();
  const { data } = await admin
    .from("announcements")
    .select("id, slug, title, status, author_id, visibility")
    .eq("id", id)
    .maybeSingle();
  return (data ?? null) as AnnouncementRow | null;
}

export async function submitAnnouncementForApproval(formData: FormData) {
  const supabase = await createSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const announcementId = String(formData.get("announcement_id") ?? "").trim();
  if (!announcementId) redirect("/dashboard/news");

  const announcement = await loadAnnouncement(announcementId);
  if (!announcement) redirect("/dashboard/news");

  const { data: profile } = await supabase.from("users").select("role").eq("id", user.id).single();
  const isAuthor = announcement.author_id === user.id;
  const isApprover = canApproveContent(profile?.role);
  if (!isAuthor && !isApprover) redirect("/dashboard");
  if (announcement.status !== "draft") redirect("/dashboard/news");

  const admin = createSupabaseAdminClient();
  const { error } = await admin
    .from("announcements")
    .update({
      status: "pending_approval",
      submitted_by: user.id,
      review_note: null,
      updated_at: new Date().toISOString(),
    })
    .eq("id", announcementId);
  if (error) redirect("/dashboard/news");

  await notifyApproversOfSubmission({
    kind: "announcement",
    itemId: announcementId,
    title: announcement.title,
    actorId: user.id,
  });

  revalidatePath("/dashboard/news");

  await logActivityEvent(admin, {
    eventType: "announcement_submitted",
    entityType: "announcement",
    entityId: announcementId,
    title: `Submitted broadcast for approval: ${announcement.title}`,
    actorId: user.id,
    details: { slug: announcement.slug },
    isRelevant: true,
  });

  redirect("/dashboard/news");
}

export async function approveAnnouncement(formData: FormData) {
  const { user } = await requireApprover();

  const announcementId = String(formData.get("announcement_id") ?? "").trim();
  if (!announcementId) redirect("/dashboard/news");

  // Decision logic lives in the shared module — same transition, fan-out,
  // author notification and activity log as before.
  const { ok } = await approvePendingItem("announcement", announcementId, user.id);
  if (!ok) redirect("/dashboard/news");

  revalidatePath("/dashboard/news");
  redirect("/dashboard/news");
}

export async function rejectAnnouncement(formData: FormData) {
  const { user } = await requireApprover();

  const announcementId = String(formData.get("announcement_id") ?? "").trim();
  const reviewNote = String(formData.get("review_note") ?? "").trim().slice(0, 500);
  if (!announcementId || !reviewNote) redirect("/dashboard/news");

  const { ok } = await rejectPendingItem("announcement", announcementId, user.id, reviewNote);
  if (!ok) redirect("/dashboard/news");

  revalidatePath("/dashboard/news");
  redirect("/dashboard/news");
}

/**
 * Scheduled broadcasts (approvers only — only approvers can schedule).
 *
 * Publish now: publishes a scheduled draft immediately, keeping its
 * visibility, and runs the full publish fan-out.
 */
export async function publishScheduledAnnouncementNow(formData: FormData) {
  const { user } = await requireApprover();

  const announcementId = String(formData.get("announcement_id") ?? "").trim();
  if (!announcementId) redirect("/dashboard/news");

  const admin = createSupabaseAdminClient();
  const { data: row } = await admin
    .from("announcements")
    .select("id, title, status, scheduled_at, author_id")
    .eq("id", announcementId)
    .maybeSingle();
  const announcement = row as { id: string; title: string; status: string | null; scheduled_at: string | null; author_id: string | null } | null;
  if (!announcement || announcement.status !== "draft" || !announcement.scheduled_at) redirect("/dashboard/news");

  const now = new Date().toISOString();
  const { error } = await admin
    .from("announcements")
    .update({ status: "published", published_at: now, scheduled_at: null, reviewed_by: user.id, updated_at: now })
    .eq("id", announcementId);
  if (error) redirect("/dashboard/news");

  await runPublishSideEffects(announcementId, user.id);

  await logActivityEvent(admin, {
    eventType: "announcement_published",
    entityType: "announcement",
    entityId: announcementId,
    title: `Published scheduled broadcast early: ${announcement.title}`,
    actorId: user.id,
    details: { scheduled: true },
    isRelevant: true,
  });

  revalidatePath("/dashboard/news");
  redirect("/dashboard/news");
}

/** Cancel the schedule on a draft — it stays a draft, just unpublished. */
export async function cancelScheduledBroadcast(formData: FormData) {
  const { user } = await requireApprover();

  const announcementId = String(formData.get("announcement_id") ?? "").trim();
  if (!announcementId) redirect("/dashboard/news");

  const admin = createSupabaseAdminClient();
  const { data: row } = await admin
    .from("announcements")
    .select("id, title, status, scheduled_at")
    .eq("id", announcementId)
    .maybeSingle();
  const announcement = row as { id: string; title: string; status: string | null; scheduled_at: string | null } | null;
  if (!announcement || announcement.status !== "draft" || !announcement.scheduled_at) redirect("/dashboard/news");

  const { error } = await admin
    .from("announcements")
    .update({ scheduled_at: null, updated_at: new Date().toISOString() })
    .eq("id", announcementId);
  if (error) redirect("/dashboard/news");

  await logActivityEvent(admin, {
    eventType: "announcement_schedule_cancelled",
    entityType: "announcement",
    entityId: announcementId,
    title: `Cancelled scheduled broadcast: ${announcement.title}`,
    actorId: user.id,
    details: {},
    isRelevant: true,
  });

  revalidatePath("/dashboard/news");
  redirect("/dashboard/news");
}
