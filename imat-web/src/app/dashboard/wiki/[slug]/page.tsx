import { createSupabaseClient } from "@/lib/supabase/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { notFound } from "next/navigation";
import Link from "next/link";
import { BookOpen, History, RotateCcw, User } from "lucide-react";
import { format } from "date-fns";
import { Breadcrumbs } from "@/components/layout/Breadcrumbs";
import BackLink from "@/components/layout/BackLink";
import { canApproveContent, canEditWiki } from "@/lib/access";
import ArticleBody from "@/components/news/ArticleBody";
import UpdatedSinceNote from "@/components/lastVisit/UpdatedSinceNote";
import NewBadge from "@/components/lastVisit/NewBadge";
import { restoreWikiVersion } from "../actions";

export const dynamic = "force-dynamic";

type WikiPage = {
  id: string;
  title: string;
  slug: string;
  category: string;
  updated_at: string;
  status: "draft" | "pending_approval" | "published" | null;
  review_note: string | null;
  author_id: string | null;
  content_markdown: string | null;
  content_tiptap_json: unknown;
  author: { full_name: string } | null;
};

function extractText(node: unknown): string[] {
  if (!node || typeof node !== "object") return [];

  const current = node as { type?: string; content?: unknown[]; text?: string };
  const lines: string[] = [];

  if (typeof current.text === "string" && current.text.trim()) {
    lines.push(current.text.trim());
  }

  if (Array.isArray(current.content)) {
    current.content.forEach((child) => {
      lines.push(...extractText(child));
    });
  }

  return lines;
}

export default async function WikiPageDetail({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const supabase = await createSupabaseClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  let canEdit = false;
  if (user?.id) {
    const { data: profile } = await supabase
      .from("users")
      .select("role")
      .eq("id", user.id)
      .single();

    // Approvers and wiki editors can edit anything. Authors of their own
    // draft/pending pages get edit access below, once the page is loaded.
    canEdit = canApproveContent(profile?.role) || canEditWiki(profile?.role);
  }

  const { data, error } = await supabase
    .from("wiki_pages")
    .select("id, title, slug, category, updated_at, status, review_note, author_id, content_markdown, content_tiptap_json, author:users!wiki_pages_author_id_fkey(full_name)")
    .eq("slug", slug)
    .single();

  if (error || !data) notFound();

  const page = data as unknown as WikiPage;

  const { data: relatedData } = await supabase
    .from("wiki_pages")
    .select("id, title, slug, category, updated_at")
    .eq("category", page.category)
    .eq("status", "published")
    .neq("id", page.id)
    .order("updated_at", { ascending: false })
    .limit(3);
  const relatedPages = (relatedData ?? []) as { id: string; title: string; slug: string }[];

  // Previous / Next within the same category (newest first): the current
  // page's neighbours in the published list. A draft/pending page is not
  // in that list, so it gets no Prev/Next.
  const { data: categoryData } = await supabase
    .from("wiki_pages")
    .select("id, title, slug")
    .eq("category", page.category)
    .eq("status", "published")
    .order("updated_at", { ascending: false });
  const categoryPages = (categoryData ?? []) as { id: string; title: string; slug: string }[];
  const currentIndex = categoryPages.findIndex((item) => item.id === page.id);
  const prevPage = currentIndex > 0 ? categoryPages[currentIndex - 1] : null;
  const nextPage =
    currentIndex >= 0 && currentIndex < categoryPages.length - 1
      ? categoryPages[currentIndex + 1]
      : null;

  // Version history: every content-changing edit snapshots the previous
  // state (see the snapshot_wiki_version trigger). Read server-side after
  // the page-visibility check above — versions never leave the server
  // for someone who cannot view this page.
  type WikiVersion = {
    id: string;
    title: string;
    slug: string;
    category: string;
    edited_by: string | null;
    created_at: string;
  };
  const admin = createSupabaseAdminClient();
  const { data: versionRows } = await admin
    .from("wiki_versions")
    .select("id, title, slug, category, edited_by, created_at")
    .eq("wiki_page_id", page.id)
    .order("created_at", { ascending: false })
    .limit(20);
  const versions = (versionRows ?? []) as WikiVersion[];
  const editorIds = Array.from(
    new Set(versions.map((v) => v.edited_by).filter((id): id is string => Boolean(id))),
  );
  const editorNames: Record<string, string> = {};
  if (editorIds.length > 0) {
    const { data: editors } = await admin.from("users").select("id, full_name").in("id", editorIds);
    for (const editor of (editors ?? []) as { id: string; full_name: string | null }[]) {
      editorNames[editor.id] = editor.full_name ?? "Unknown editor";
    }
  }

  const isPageAuthor = user?.id != null && page.author_id === user.id;
  // Authors may open the editor for their own pages at any status — editing
  // a published page sends it back for approval (see the edit page).
  canEdit = canEdit || isPageAuthor;
  // Pages written before the Markdown move have no content_markdown; fall
  // back to the legacy TipTap JSON text (flattened, but readable).
  const contentLines = page.content_markdown ? null : extractText(page.content_tiptap_json);

  return (
    <div className="max-w-4xl mx-auto animate-in fade-in duration-500 px-4 sm:px-6 pb-20">
      <Breadcrumbs className="mb-8" />

      <div className="bg-bg2 border border-soft rounded-xl p-5 sm:p-8">
        <div className="inline-flex items-center gap-2 text-primary font-mono text-xs uppercase tracking-wider bg-primary/10 px-3 py-1 rounded-full border border-primary/20 mb-5 w-fit">
          <BookOpen size={14} /> {page.category}
        </div>
        <UpdatedSinceNote updatedAt={page.updated_at} />
        {page.status === "pending_approval" && (
          <div className="mb-4 inline-flex items-center gap-2 rounded-full border border-warning/40 bg-warning/10 px-3 py-1 text-xs font-semibold text-warning">
            Pending approval — not live yet
          </div>
        )}
        {page.status === "draft" && (
          <div className="mb-4 inline-flex items-center gap-2 rounded-full border border-soft bg-bg px-3 py-1 text-xs font-semibold text-text3">
            Draft — not live yet
          </div>
        )}
        <h1 className="text-3xl md:text-4xl font-bold text-textDefault mb-4">{page.title}</h1>
        {page.status === "draft" && page.review_note && isPageAuthor && (
          <p className="mb-4 rounded-xl border border-warning/40 bg-warning/10 px-4 py-3 text-sm text-textDefault">
            <span className="font-semibold">Returned for changes: </span>
            {page.review_note}
          </p>
        )}
        <div className="flex flex-wrap items-center gap-4 text-sm text-text3 font-mono border-b border-soft pb-4 mb-6">
          <span className="flex items-center gap-2"><User size={14} /> {page.author?.full_name ?? "Unknown author"}</span>
          <span>{format(new Date(page.updated_at), "MMMM d, yyyy")}</span>
          {canEdit && (
            <Link href={`/dashboard/wiki/${page.slug}/edit`} className="ml-auto inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-white hover:brightness-110 transition-colors">
              Edit Page
            </Link>
          )}
        </div>

        {page.content_markdown ? (
          <ArticleBody markdown={page.content_markdown} />
        ) : contentLines && contentLines.length > 0 ? (
          <div className="space-y-4 text-text2 leading-relaxed">
            {contentLines.map((line, index) => (
              <p key={index}>{line}</p>
            ))}
          </div>
        ) : (
          <p className="italic text-text3">This page does not yet have content.</p>
        )}
      </div>

      <div className="mt-8 flex flex-col gap-6">
        <div id="versions">
          <h2 className="mb-3 flex items-center gap-2 text-sm font-mono uppercase tracking-wider text-text3">
            <History size={14} /> Version history
          </h2>
          {versions.length === 0 ? (
            <p className="rounded-lg border border-soft bg-bg2 px-4 py-3 text-sm text-text3">
              No earlier versions yet — the first one is saved automatically the next time this page is edited.
            </p>
          ) : (
            <ul className="space-y-2">
              {versions.map((version) => (
                <li key={version.id} className="flex flex-wrap items-center gap-3 rounded-lg border border-soft bg-bg2 px-4 py-3">
                  <div className="min-w-0 flex-1">
                    <p className="flex flex-wrap items-center gap-2 text-sm font-semibold text-textDefault">
                      {version.title}
                      <NewBadge createdAt={version.created_at} />
                    </p>
                    <p className="text-xs text-text3">
                      {format(new Date(version.created_at), "MMM d, yyyy h:mm a")}
                      {version.edited_by ? ` · ${editorNames[version.edited_by] ?? "Unknown editor"}` : ""}
                      {` · ${version.category}`}
                    </p>
                  </div>
                  {canEdit && (
                    <form action={restoreWikiVersion}>
                      <input type="hidden" name="wiki_version_id" value={version.id} />
                      <button type="submit" className="inline-flex items-center gap-1.5 rounded-lg border border-soft px-3 py-1.5 text-xs font-semibold text-textDefault hover:border-primary hover:text-primary transition-colors">
                        <RotateCcw size={14} /> Restore
                      </button>
                    </form>
                  )}
                </li>
              ))}
            </ul>
          )}
          <p className="mt-2 text-xs text-text3">
            Restoring a version saves it as the current page — the text it replaces stays in history, so a restore can itself be undone.
          </p>
        </div>
        {relatedPages.length > 0 && (
          <div>
            <h2 className="mb-3 text-sm font-mono uppercase tracking-wider text-text3">More in {page.category}</h2>
            <ul className="space-y-2">
              {relatedPages.map((related) => (
                <li key={related.id}>
                  <Link href={`/dashboard/wiki/${related.slug}`} className="block rounded-lg border border-soft bg-bg2 px-4 py-3 text-sm font-semibold text-textDefault hover:border-primary hover:text-primary transition-colors">
                    {related.title}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        )}
        {(prevPage || nextPage) && (
          <nav aria-label="Browse pages in this category" className="mt-8 flex items-center justify-between gap-3 border-t border-soft pt-5">
            {prevPage ? (
              <Link href={`/dashboard/wiki/${prevPage.slug}`} className="inline-flex items-center gap-1.5 text-sm font-semibold text-primary hover:underline">
                ← Previous
              </Link>
            ) : (
              <span />
            )}
            {nextPage ? (
              <Link href={`/dashboard/wiki/${nextPage.slug}`} className="inline-flex items-center gap-1.5 text-sm font-semibold text-primary hover:underline">
                Next →
              </Link>
            ) : (
              <span />
            )}
          </nav>
        )}
        <BackLink href="/dashboard/wiki" label="all wiki pages" className="w-fit" />
      </div>
    </div>
  );
}