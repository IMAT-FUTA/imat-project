import { redirect } from "next/navigation";
import { Suspense } from "react";
import { CheckCircle2 } from "lucide-react";
import { createSupabaseClient } from "@/lib/supabase/server";
import { canApproveContent } from "@/lib/access";
import { Breadcrumbs } from "@/components/layout/Breadcrumbs";
import { approveApproval, rejectApproval } from "./actions";
import ApprovalsList, { type QueueItem } from "./ApprovalsList";

export const dynamic = "force-dynamic";

// Mirrors the wiki detail page: TipTap JSON has no HTML, so the full text
// is recovered by walking the document tree and collecting text nodes.
function extractWikiText(node: unknown): string[] {
  if (!node || typeof node !== "object") return [];
  const current = node as { type?: string; content?: unknown[]; text?: string };
  const lines: string[] = [];
  if (typeof current.text === "string" && current.text.trim()) {
    lines.push(current.text.trim());
  }
  if (Array.isArray(current.content)) {
    current.content.forEach((child) => {
      lines.push(...extractWikiText(child));
    });
  }
  return lines;
}

// Report queue cards show the period as "Nov 1 – Nov 28, 2026".
function formatPeriod(iso: string): string {
  const date = new Date(`${iso}T00:00:00`);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

// Collapsed queue cards show the excerpt, so a wiki item needs one too.
// Take the first non-empty line of the Markdown body (headings, list
// markers and emphasis stripped), truncated to ~140 chars.
function wikiExcerpt(markdown: string | null, contentLines: string[]): string {
  const lines = (markdown ?? "")
    .split(/\r?\n/)
    .map((line) =>
      line
        .replace(/^#{1,6}\s+/, "")
        .replace(/^[-*]\s+/, "")
        .replace(/^\d+[.)]\s+/, "")
        .replace(/[*_`]/g, "")
        .trim(),
    )
    .filter(Boolean);
  const first = lines[0] ?? contentLines[0] ?? "";
  return first.length > 140 ? `${first.slice(0, 137).trimEnd()}…` : first;
}

export default async function ApprovalsPage() {
  const supabase = await createSupabaseClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const { data: profile } = await supabase
    .from("users")
    .select("role")
    .eq("id", user.id)
    .single();

  // Owner/admin only — everyone else goes back to the dashboard.
  if (!canApproveContent(profile?.role)) redirect("/dashboard");

  const [announcements, wikiPages, evidenceItems, pendingReports] = await Promise.all([
    supabase
      .from("announcements")
      .select("id, title, body, excerpt, topic, image_url, video_url, updated_at, author_id")
      .eq("status", "pending_approval")
      .order("updated_at", { ascending: false }),
    supabase
      .from("wiki_pages")
      .select("id, title, slug, category, content_markdown, content_tiptap_json, updated_at, author_id")
      .eq("status", "pending_approval")
      .order("updated_at", { ascending: false }),
    supabase
      .from("evidence_gallery")
      .select("id, title, description, category, before_image_url, after_image_url, before_caption, after_caption, defect_id, updated_at, created_by")
      .eq("status", "pending_approval")
      .order("updated_at", { ascending: false }),
    supabase
      .from("reports")
      .select("id, title, period_start, period_end, defects_included, updated_at, authored_by")
      .eq("status", "pending_approval")
      .order("updated_at", { ascending: false }),
  ]);

  const announcementRows = (announcements.data ?? []) as Array<{
    id: string;
    title: string;
    body: string;
    excerpt: string | null;
    topic: string | null;
    image_url: string | null;
    video_url: string | null;
    updated_at: string;
    author_id: string | null;
  }>;
  const wikiRows = (wikiPages.data ?? []) as Array<{
    id: string;
    title: string;
    slug: string;
    category: string;
    content_markdown: string | null;
    content_tiptap_json: unknown;
    updated_at: string;
    author_id: string | null;
  }>;
  const evidenceRows = (evidenceItems.data ?? []) as Array<{
    id: string;
    title: string;
    description: string;
    category: string;
    before_image_url: string;
    after_image_url: string | null;
    before_caption: string | null;
    after_caption: string | null;
    defect_id: string | null;
    updated_at: string;
    created_by: string | null;
  }>;
  const reportRows = (pendingReports.data ?? []) as Array<{
    id: string;
    title: string;
    period_start: string;
    period_end: string;
    defects_included: unknown;
    updated_at: string;
    authored_by: string | null;
  }>;

  const authorIds = Array.from(
    new Set(
      [
        ...announcementRows.map((row) => row.author_id),
        ...wikiRows.map((row) => row.author_id),
        ...evidenceRows.map((row) => row.created_by),
        ...reportRows.map((row) => row.authored_by),
      ].filter((id): id is string => Boolean(id)),
    ),
  );
  const authorNames = new Map<string, string>();
  if (authorIds.length > 0) {
    const { data: authors } = await supabase
      .from("users")
      .select("id, full_name")
      .in("id", authorIds);
    for (const author of (authors ?? []) as Array<{ id: string; full_name: string | null }>) {
      authorNames.set(author.id, author.full_name ?? "Unknown author");
    }
  }

  const defectIds = Array.from(
    new Set(evidenceRows.map((row) => row.defect_id).filter((id): id is string => Boolean(id))),
  );
  const defectDetails = new Map<string, { title: string; status: string }>();
  if (defectIds.length > 0) {
    const { data: defects } = await supabase
      .from("defects")
      .select("id, title, status")
      .in("id", defectIds);
    for (const defect of (defects ?? []) as Array<{ id: string; title: string; status: string }>) {
      defectDetails.set(defect.id, { title: defect.title, status: defect.status });
    }
  }

  const items: QueueItem[] = [
    ...announcementRows.map((row) => ({
      kind: "announcement" as const,
      id: row.id,
      title: row.title,
      excerpt: row.excerpt ?? "",
      detail: row.topic ?? "Broadcast",
      authorName: row.author_id ? authorNames.get(row.author_id) ?? "Unknown author" : "Unknown author",
      updatedAt: row.updated_at,
      managerHref: `/dashboard/news#announcement-${row.id}`,
      body: row.body,
      imageUrl: row.image_url,
      videoUrl: row.video_url,
    })),
    ...wikiRows.map((row) => ({
      kind: "wiki" as const,
      id: row.id,
      title: row.title,
      excerpt: wikiExcerpt(row.content_markdown, extractWikiText(row.content_tiptap_json)),
      detail: row.category,
      authorName: row.author_id ? authorNames.get(row.author_id) ?? "Unknown author" : "Unknown author",
      updatedAt: row.updated_at,
      managerHref: `/dashboard/wiki/${row.slug}`,
      markdown: row.content_markdown ?? null,
      contentLines: extractWikiText(row.content_tiptap_json),
    })),
    ...evidenceRows.map((row) => ({
      kind: "evidence" as const,
      id: row.id,
      title: row.title,
      excerpt: row.description,
      detail: row.category,
      authorName: row.created_by ? authorNames.get(row.created_by) ?? "Unknown author" : "Unknown author",
      updatedAt: row.updated_at,
      managerHref: `/dashboard/evidence#evidence-${row.id}`,
      beforeImageUrl: row.before_image_url,
      afterImageUrl: row.after_image_url,
      beforeCaption: row.before_caption ?? null,
      afterCaption: row.after_caption ?? null,
      defect: row.defect_id
        ? {
            id: row.defect_id,
            title: defectDetails.get(row.defect_id)?.title ?? row.defect_id,
            status: defectDetails.get(row.defect_id)?.status ?? "",
          }
        : null,
    })),
    ...reportRows.map((row) => {
      const defectCount = Array.isArray(row.defects_included) ? row.defects_included.length : 0;
      const period = `${formatPeriod(row.period_start)} – ${formatPeriod(row.period_end)}`;
      return {
        kind: "report" as const,
        id: row.id,
        title: row.title,
        excerpt: `${defectCount} defect${defectCount === 1 ? "" : "s"} included · ${period}`,
        detail: period,
        authorName: row.authored_by ? authorNames.get(row.authored_by) ?? "Unknown author" : "Unknown author",
        updatedAt: row.updated_at,
        managerHref: `/dashboard/reports/${row.id}`,
        reportMeta: {
          periodStart: formatPeriod(row.period_start),
          periodEnd: formatPeriod(row.period_end),
          defectCount,
        },
      };
    }),
  ].sort((a, b) => new Date(a.updatedAt).getTime() - new Date(b.updatedAt).getTime());

  return (
    <div className="mx-auto max-w-6xl animate-in fade-in duration-500 px-4 pb-16 pt-4 sm:px-6 sm:pt-6">
      <Breadcrumbs className="mb-3 sm:mb-8" />

      <div className="mb-3 sm:mb-8">
        <div className="mb-4 inline-flex items-center gap-2 rounded-full border border-warning/40 bg-warning/10 px-3 py-1 text-xs font-mono uppercase tracking-wider text-warning">
          <CheckCircle2 size={14} /> Approvals
        </div>
        <h1 className="mb-2 text-2xl font-bold text-textDefault md:text-3xl">Review queue</h1>
        <p className="hidden max-w-2xl text-text2 sm:block">
          Everything waiting for approval across broadcasts, wiki, evidence and reports, in one place.
          Open a row to read it in full before you decide — approving publishes it,
          rejecting sends it back to its author as a draft with your note.
        </p>
      </div>

      <Suspense fallback={<div className="p-12 text-center text-text3 font-mono">Loading review queue...</div>}>
        <ApprovalsList items={items} approveApproval={approveApproval} rejectApproval={rejectApproval} />
      </Suspense>
    </div>
  );
}
