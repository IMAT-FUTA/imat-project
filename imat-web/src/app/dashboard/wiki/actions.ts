"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createSupabaseClient } from "@/lib/supabase/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { canApproveContent, canEditWiki } from "@/lib/access";
import { logActivityEvent } from "@/lib/activity/logEvent";
import { notifyApproversOfSubmission } from "@/lib/announcements/notify";
import { approvePendingItem, rejectPendingItem, requireApprover } from "@/lib/approvals/decide";

/**
 * Approval workflow for wiki pages (server actions — the enforcement point).
 *
 * Allowed transitions:
 *   draft -> pending_approval   (author, or an approver on their behalf)
 *   pending_approval -> published (owner/admin only)
 *   pending_approval -> draft   (owner/admin only, with a review note)
 * Wiki editors (documentation_officer/president) publish directly on create;
 * every other member submits for approval. Buttons alone never enforce this.
 */

type WikiRow = {
  id: string;
  slug: string | null;
  title: string;
  status: "draft" | "pending_approval" | "published" | null;
  author_id: string | null;
};

async function loadWikiPage(id: string): Promise<WikiRow | null> {
  const admin = createSupabaseAdminClient();
  const { data } = await admin.from("wiki_pages").select("id, slug, title, status, author_id").eq("id", id).maybeSingle();
  return (data ?? null) as WikiRow | null;
}

export async function submitWikiPageForApproval(formData: FormData) {
  const supabase = await createSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const pageId = String(formData.get("wiki_page_id") ?? "").trim();
  if (!pageId) redirect("/dashboard/wiki");

  const page = await loadWikiPage(pageId);
  if (!page) redirect("/dashboard/wiki");

  const { data: profile } = await supabase.from("users").select("role").eq("id", user.id).single();
  const isAuthor = page.author_id === user.id;
  const isApprover = canApproveContent(profile?.role);
  if (!isAuthor && !isApprover) redirect("/dashboard");
  if (page.status !== "draft") redirect("/dashboard/wiki");

  const admin = createSupabaseAdminClient();
  const { error } = await admin
    .from("wiki_pages")
    .update({ status: "pending_approval", submitted_by: user.id, review_note: null, updated_at: new Date().toISOString() })
    .eq("id", pageId);
  if (error) redirect("/dashboard/wiki");

  await notifyApproversOfSubmission({ kind: "wiki", itemId: pageId, title: page.title, actorId: user.id });

  await logActivityEvent(admin, {
    eventType: "wiki_submitted",
    entityType: "wiki_page",
    entityId: pageId,
    title: `Submitted wiki page for approval: ${page.title}`,
    actorId: user.id,
    details: { slug: page.slug },
    isRelevant: true,
  });

  revalidatePath("/dashboard/wiki");
  redirect("/dashboard/wiki");
}

export async function approveWikiPage(formData: FormData) {
  const { user } = await requireApprover();

  const pageId = String(formData.get("wiki_page_id") ?? "").trim();
  if (!pageId) redirect("/dashboard/wiki");

  // Decision logic lives in the shared module — same transition, author
  // notification and activity log as before.
  const { ok } = await approvePendingItem("wiki", pageId, user.id);
  if (!ok) redirect("/dashboard/wiki");

  revalidatePath("/dashboard/wiki");
  redirect("/dashboard/wiki");
}

export async function rejectWikiPage(formData: FormData) {
  const { user } = await requireApprover();

  const pageId = String(formData.get("wiki_page_id") ?? "").trim();
  const reviewNote = String(formData.get("review_note") ?? "").trim().slice(0, 500);
  if (!pageId || !reviewNote) redirect("/dashboard/wiki");

  const { ok } = await rejectPendingItem("wiki", pageId, user.id, reviewNote);
  if (!ok) redirect("/dashboard/wiki");

  revalidatePath("/dashboard/wiki");
  redirect("/dashboard/wiki");
}

/**
 * Restore an earlier version of a wiki page.
 *
 * Restoring is itself an edit: the database trigger snapshots the text being
 * replaced first, so a restore can itself be undone from history. Same
 * status rule as editing — an author-only restore of a published page sends
 * it back for approval; approvers and wiki editors keep the status.
 */
export async function restoreWikiVersion(formData: FormData) {
  const supabase = await createSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const versionId = String(formData.get("wiki_version_id") ?? "").trim();
  if (!versionId) redirect("/dashboard/wiki");

  const admin = createSupabaseAdminClient();
  const { data: versionRow } = await admin
    .from("wiki_versions")
    .select("id, wiki_page_id, title, slug, category, content_markdown, content_tiptap_json")
    .eq("id", versionId)
    .single();
  const version = versionRow as {
    id: string;
    wiki_page_id: string;
    title: string;
    slug: string;
    category: string;
    content_markdown: string | null;
    content_tiptap_json: unknown;
  } | null;
  if (!version) redirect("/dashboard/wiki");

  const page = await loadWikiPage(version.wiki_page_id);
  if (!page) redirect("/dashboard/wiki");

  const { data: profile } = await supabase.from("users").select("role").eq("id", user.id).single();
  const isAuthor = page.author_id === user.id;
  const isApprover = canApproveContent(profile?.role);
  const isEditor = canEditWiki(profile?.role);
  if (!isAuthor && !isApprover && !isEditor) redirect("/dashboard");

  const flipsToPending = isAuthor && !isApprover && !isEditor && page.status === "published";

  const { error } = await admin
    .from("wiki_pages")
    .update({
      title: version.title,
      slug: version.slug,
      category: version.category,
      content_markdown: version.content_markdown,
      content_tiptap_json: version.content_tiptap_json ?? {},
      last_edited_by: user.id,
      ...(flipsToPending ? { status: "pending_approval", submitted_by: user.id, review_note: null } : {}),
    })
    .eq("id", page.id);
  if (error) redirect(`/dashboard/wiki/${page.slug ?? ""}`);

  if (flipsToPending) {
    await notifyApproversOfSubmission({ kind: "wiki", itemId: page.id, title: version.title, actorId: user.id });
  }

  await logActivityEvent(admin, {
    eventType: "wiki_restored",
    entityType: "wiki_page",
    entityId: page.id,
    title: flipsToPending ? `Restored wiki version and submitted for approval: ${version.title}` : `Restored wiki version: ${version.title}`,
    actorId: user.id,
    details: { slug: version.slug },
    isRelevant: true,
  });

  revalidatePath("/dashboard/wiki");
  redirect(`/dashboard/wiki/${version.slug}`);
}
