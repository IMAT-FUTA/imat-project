"use server";

import { revalidatePath } from "next/cache";
import { revalidatePublicDefectsFeed } from "@/lib/revalidateFeed";
import { createSupabaseClient } from "@/lib/supabase/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { logActivityEvent } from "@/lib/activity/logEvent";
import {
  canAssessDefect,
  canEditDefect,
  canReassignDefect,
  canUpdateDefectStatus,
  defectAssessRoles,
  defectEditRoles,
  defectReassignRoles,
  defectStatusRoles,
} from "@/lib/access";
import { DEFECT_STATUSES, DEFECT_TYPES } from "@/lib/defectOptions";
import { sanitizeMultilineText, sanitizeNumericText, sanitizePlainText } from "@/lib/inputSanitizer";
import { deliverNotification } from "@/lib/notifications/deliver";
import { defectStatusEmail, sendEmail } from "@/lib/email";
import { STATUS_LABEL } from "@/lib/defects";

/**
 * Defect lifecycle mutations — the single enforcement point for status
 * changes, reassignment, edits, photo adds and follow-up assessments.
 *
 * Every action verifies the signed-in user's role from the users table and
 * runs the write through the service-role client, so a forged client call
 * cannot bypass the gate. The defects RLS UPDATE policy mirrors the
 * status-change role set as defence in depth (migration
 * 20261129_defect_update_role_gate.sql). Status changes always write a
 * defect_history row (with the required note) and an activity log entry.
 */

export type LifecycleResult = { ok: boolean; error?: string };

type Actor = { id: string; role: string | null; fullName: string };

async function getActor(): Promise<Actor | null> {
  const supabase = await createSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;
  const { data: profile } = await supabase
    .from("users")
    .select("role, full_name")
    .eq("id", user.id)
    .single();
  return { id: user.id, role: profile?.role ?? null, fullName: profile?.full_name ?? "Unknown" };
}

function revalidateDefect(defectId: string) {
  revalidatePath(`/dashboard/defects/${defectId}`);
  revalidatePath(`/issues/${defectId}`);
  revalidatePath("/dashboard/defects");
  revalidatePath("/issues");
  // Every dashboard lifecycle change (status, edit, reassign, photos,
  // assessment) goes through this helper — purge the cached public feed
  // too, so the tracker and map show the change on the next load.
  revalidatePublicDefectsFeed();
}

const OFFICER_ROLES = ["field_officer", "technical_officer", "works_dept", "admin", "owner"];

/**
 * Notify the people who care about a defect — the reporter (when a member),
 * the assigned officer, owner/admin, and anyone who followed the defect —
 * on status changes and reassignments only (never on edits or photo adds).
 * Delivery respects each recipient's defect-update preference and never
 * throws, so a notification failure can never fail the lifecycle action
 * itself.
 */
async function notifyDefectWatchers(input: {
  defectId: string;
  actorId: string;
  title: string;
  body: string;
}): Promise<void> {
  const admin = createSupabaseAdminClient();
  const { data: defect } = await admin
    .from("defects")
    .select("reported_by, assigned_to")
    .eq("id", input.defectId)
    .maybeSingle();
  const { data: approvers } = await admin
    .from("users")
    .select("id")
    .eq("status", "active")
    .in("role", ["owner", "admin"]);
  const { data: followers } = await admin
    .from("defect_follows")
    .select("user_id")
    .eq("defect_id", input.defectId);

  const recipientIds = [
    defect?.reported_by ?? null,
    defect?.assigned_to ?? null,
    ...(approvers ?? []).map((row) => row.id),
    ...(followers ?? []).map((row) => row.user_id),
  ].filter((id): id is string => Boolean(id));

  await deliverNotification({
    recipientIds,
    actorId: input.actorId,
    type: "defect_update",
    event: "defects",
    title: input.title,
    body: input.body,
    href: `/dashboard/defects/${input.defectId}`,
    tag: `defect-${input.defectId}`,
  });
}

export async function updateDefectStatus(
  defectId: string,
  newStatus: string,
  note: string,
): Promise<LifecycleResult> {
  const actor = await getActor();
  if (!actor) return { ok: false, error: "Sign in to change a defect status." };
  if (!canUpdateDefectStatus(actor.role)) {
    return {
      ok: false,
      error: `Your role (${actor.role ?? "unknown"}) cannot change defect statuses. Only ${defectStatusRoles.join(", ")} can.`,
    };
  }
  const cleanNote = sanitizePlainText(note, 500).trim();
  if (!cleanNote) return { ok: false, error: "Add a short note explaining the status change." };
  if (!DEFECT_STATUSES.includes(newStatus as (typeof DEFECT_STATUSES)[number])) {
    return { ok: false, error: "Unknown status." };
  }

  const admin = createSupabaseAdminClient();
  const { data: defect } = await admin
    .from("defects")
    .select("id, title, status, reporter_email, reporter_name")
    .eq("id", defectId)
    .maybeSingle();
  if (!defect) return { ok: false, error: "Defect not found." };
  if (defect.status === newStatus) return { ok: false, error: "Defect is already in this state." };
  // Reopen is the only way back to "reported": a resolved defect can be
  // sent back, but an in-flight defect cannot be reset to unreported.
  if (newStatus === "reported" && defect.status !== "resolved") {
    return { ok: false, error: "Only a resolved defect can be reopened." };
  }

  // resolved_at powers the analytics average resolution time: stamp it on
  // resolve, clear it on reopen (the only way back to "reported").
  const statusUpdate: { status: string; resolved_at?: string | null } = { status: newStatus };
  if (newStatus === "resolved") statusUpdate.resolved_at = new Date().toISOString();
  if (newStatus === "reported") statusUpdate.resolved_at = null;

  const { error: updateError } = await admin
    .from("defects")
    .update(statusUpdate)
    .eq("id", defectId);
  if (updateError) return { ok: false, error: "Failed to update status." };

  await admin.from("defect_history").insert({
    defect_id: defectId,
    old_status: defect.status,
    new_status: newStatus,
    changed_by: actor.id,
    notes: cleanNote,
  });

  await logActivityEvent(admin, {
    eventType: "defect_status_updated",
    entityType: "defect",
    entityId: defectId,
    title: `Updated defect ${defectId} status to ${newStatus.replace(/_/g, " ")}`,
    actorId: actor.id,
    details: { oldStatus: defect.status, newStatus, note: cleanNote },
    isRelevant: true,
  });

  const statusLabel = STATUS_LABEL[newStatus] ?? newStatus.replace(/_/g, " ");
  const oldLabel = STATUS_LABEL[defect.status] ?? defect.status.replace(/_/g, " ");
  await notifyDefectWatchers({
    defectId,
    actorId: actor.id,
    title: `Defect ${defectId} is now ${statusLabel}`,
    body: `${defect.title} — status changed from ${oldLabel} to ${statusLabel}. Note: ${cleanNote}`,
  });

  // Escalation goes to the Works Department, not just the watchers: every
  // active works_dept member gets the in-app + email + push delivery
  // (per-event preferences applied inside deliverNotification, actor excluded).
  if (newStatus === "escalated") {
    const { data: worksMembers } = await admin
      .from("users")
      .select("id")
      .eq("role", "works_dept")
      .eq("status", "active");
    const worksIds = (worksMembers ?? []).map((member) => member.id);
    if (worksIds.length > 0) {
      await deliverNotification({
        recipientIds: worksIds,
        actorId: actor.id,
        type: "defect_update",
        event: "defects",
        title: `Defect ${defectId} escalated to Works`,
        body: `${defect.title} — escalated by ${actor.fullName}. Note: ${cleanNote}`,
        href: `/dashboard/defects/${defectId}`,
        tag: `defect-${defectId}-escalated`,
      });
    }
  }

  // Public reporters hear nothing today when their issue moves — email the
  // address they left on the report, but only when one was left. sendEmail
  // never throws, so a failed send can never fail the status change itself.
  if (defect.reporter_email) {
    const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || "https://imat-futa.vercel.app";
    const template = defectStatusEmail({
      defectId,
      title: defect.title,
      statusLabel,
      resolved: newStatus === "resolved",
      url: `${siteUrl}/issues/${defectId}`,
      name: defect.reporter_name ?? undefined,
    });
    await sendEmail({ to: defect.reporter_email, ...template, type: "defect_update" });
  }

  revalidateDefect(defectId);
  return { ok: true };
}

export async function reassignDefect(defectId: string, assigneeId: string): Promise<LifecycleResult> {
  const actor = await getActor();
  if (!actor) return { ok: false, error: "Sign in to reassign a defect." };
  if (!canReassignDefect(actor.role)) {
    return {
      ok: false,
      error: `Your role (${actor.role ?? "unknown"}) cannot reassign defects. Only ${defectReassignRoles.join(", ")} can.`,
    };
  }

  const admin = createSupabaseAdminClient();
  const { data: target } = await admin
    .from("users")
    .select("id, full_name, role, status")
    .eq("id", assigneeId)
    .maybeSingle();
  if (!target || target.status !== "active" || !OFFICER_ROLES.includes(target.role ?? "")) {
    return { ok: false, error: "Pick an active officer to assign this defect to." };
  }

  const { data: defect } = await admin
    .from("defects")
    .select("id, title, status, assigned_to, assignee:users!defects_assigned_to_fkey(full_name)")
    .eq("id", defectId)
    .maybeSingle();
  if (!defect) return { ok: false, error: "Defect not found." };
  if (defect.assigned_to === assigneeId) return { ok: false, error: "This defect is already assigned to them." };

  const previousName =
    (defect.assignee as unknown as { full_name?: string } | null)?.full_name ?? "Unassigned";
  const { error: updateError } = await admin
    .from("defects")
    .update({ assigned_to: assigneeId })
    .eq("id", defectId);
  if (updateError) return { ok: false, error: "Failed to reassign defect." };

  // Reassignment is a lifecycle event too: it goes on the timeline as a
  // history row with no status change, so the timeline tells the whole story.
  await admin.from("defect_history").insert({
    defect_id: defectId,
    old_status: defect.status,
    new_status: defect.status,
    changed_by: actor.id,
    notes: `Reassigned from ${previousName} to ${target.full_name}`,
  });

  await logActivityEvent(admin, {
    eventType: "defect_reassigned",
    entityType: "defect",
    entityId: defectId,
    title: `Reassigned defect ${defectId} to ${target.full_name}`,
    actorId: actor.id,
    details: { previousAssignee: previousName, newAssignee: target.full_name },
    isRelevant: true,
  });

  await notifyDefectWatchers({
    defectId,
    actorId: actor.id,
    title: `Defect ${defectId} assigned to ${target.full_name}`,
    body: `${defect.title} — reassigned from ${previousName} to ${target.full_name}.`,
  });

  revalidateDefect(defectId);
  return { ok: true };
}

export type DefectEditInput = {
  title: string;
  description: string;
  category: string;
  defect_type: string;
  campus_zone_id: string;
  affected_area_sqm: string;
  severity: number;
};

export async function updateDefectDetails(defectId: string, input: DefectEditInput): Promise<LifecycleResult> {
  const actor = await getActor();
  if (!actor) return { ok: false, error: "Sign in to edit a defect." };
  if (!canEditDefect(actor.role)) {
    return {
      ok: false,
      error: `Your role (${actor.role ?? "unknown"}) cannot edit defects. Only ${defectEditRoles.join(", ")} can.`,
    };
  }

  const title = sanitizePlainText(input.title, 120).trim();
  const description = sanitizeMultilineText(input.description, 4000).trim();
  const category = sanitizePlainText(input.category, 20).trim();
  const defectType = sanitizePlainText(input.defect_type, 120).trim();
  const area = sanitizeNumericText(input.affected_area_sqm, 16).trim();
  if (!title || !description) return { ok: false, error: "Title and description are required." };
  if (!Object.keys(DEFECT_TYPES).includes(category)) return { ok: false, error: "Unknown category." };
  if (!DEFECT_TYPES[category].includes(defectType)) {
    return { ok: false, error: "That defect type does not belong to the chosen category." };
  }
  if (!Number.isInteger(input.severity) || input.severity < 1 || input.severity > 5) {
    return { ok: false, error: "Severity must be between 1 and 5." };
  }

  const admin = createSupabaseAdminClient();
  const { data: zone } = await admin
    .from("campus_zones")
    .select("id")
    .eq("id", sanitizePlainText(input.campus_zone_id, 80))
    .maybeSingle();
  if (!zone) return { ok: false, error: "Pick a valid campus zone." };

  const { error } = await admin
    .from("defects")
    .update({
      title,
      description,
      category,
      defect_type: defectType,
      campus_zone_id: zone.id,
      affected_area_sqm: area ? parseFloat(area) : null,
      severity: input.severity,
    })
    .eq("id", defectId);
  if (error) return { ok: false, error: "Failed to save the defect." };

  await logActivityEvent(admin, {
    eventType: "defect_updated",
    entityType: "defect",
    entityId: defectId,
    title: `Edited defect ${defectId}: ${title}`,
    actorId: actor.id,
    details: { category, defectType },
    isRelevant: true,
  });

  revalidateDefect(defectId);
  return { ok: true };
}

export async function addDefectPhotos(defectId: string, urls: string[]): Promise<LifecycleResult> {
  const actor = await getActor();
  if (!actor) return { ok: false, error: "Sign in to add photos." };

  const cleanUrls = urls
    .map((u) => u.trim())
    .filter((u) => u.startsWith("https://"))
    .slice(0, 4);
  if (cleanUrls.length === 0) return { ok: false, error: "No valid photo URLs to add." };

  const admin = createSupabaseAdminClient();
  const { data: defect } = await admin
    .from("defects")
    .select("id, photos, reported_by")
    .eq("id", defectId)
    .maybeSingle();
  if (!defect) return { ok: false, error: "Defect not found." };
  // The reporter may add follow-up photos to their own defect; everyone
  // else needs a status-change role.
  if (defect.reported_by !== actor.id && !canUpdateDefectStatus(actor.role)) {
    return { ok: false, error: "Only the reporter or an officer can add photos to this defect." };
  }

  const existing = Array.isArray(defect.photos) ? (defect.photos as string[]) : [];
  const merged = [...existing, ...cleanUrls].slice(0, 12);
  const { error } = await admin.from("defects").update({ photos: merged }).eq("id", defectId);
  if (error) return { ok: false, error: "Failed to add photos." };

  await logActivityEvent(admin, {
    eventType: "defect_photos_added",
    entityType: "defect",
    entityId: defectId,
    title: `Added ${cleanUrls.length} photo(s) to defect ${defectId}`,
    actorId: actor.id,
    details: { count: cleanUrls.length },
    isRelevant: true,
  });

  revalidateDefect(defectId);
  return { ok: true };
}

export type AssessmentInput = {
  fieldNotes: string;
  recommendations: string;
  affectedArea: string;
  photos: string[];
};

export async function addAssessment(defectId: string, input: AssessmentInput): Promise<LifecycleResult> {
  const actor = await getActor();
  if (!actor) return { ok: false, error: "Sign in to record an assessment." };
  if (!canAssessDefect(actor.role)) {
    return {
      ok: false,
      error: `Your role (${actor.role ?? "unknown"}) cannot record assessments. Only ${defectAssessRoles.join(", ")} can.`,
    };
  }

  const fieldNotes = sanitizeMultilineText(input.fieldNotes, 4000).trim();
  const recommendations = sanitizeMultilineText(input.recommendations, 2000).trim();
  const area = sanitizeNumericText(input.affectedArea, 16).trim();
  const photos = input.photos.map((u) => u.trim()).filter((u) => u.startsWith("https://")).slice(0, 4);
  if (!fieldNotes) return { ok: false, error: "Field notes are required." };

  const admin = createSupabaseAdminClient();
  const { data: defect } = await admin.from("defects").select("id").eq("id", defectId).maybeSingle();
  if (!defect) return { ok: false, error: "Defect not found." };

  const { error } = await admin.from("assessments").insert({
    defect_id: defectId,
    officer_id: actor.id,
    field_notes: fieldNotes,
    measurement_data: area ? { affected_area: area } : {},
    recommendations: recommendations || null,
    photos,
  });
  if (error) return { ok: false, error: "Failed to save the assessment." };

  if (area) {
    await admin.from("defects").update({ affected_area_sqm: parseFloat(area) }).eq("id", defectId);
  }

  await logActivityEvent(admin, {
    eventType: "defect_assessment_added",
    entityType: "defect",
    entityId: defectId,
    title: `Recorded a follow-up assessment on defect ${defectId}`,
    actorId: actor.id,
    details: { hasPhotos: photos.length > 0 },
    isRelevant: true,
  });

  revalidateDefect(defectId);
  return { ok: true };
}
