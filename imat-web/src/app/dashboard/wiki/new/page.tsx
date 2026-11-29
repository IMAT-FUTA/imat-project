"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, PlusCircle } from "lucide-react";
import { createSupabaseClient } from "@/lib/supabase/client";
import { logActivityEvent } from "@/lib/activity/logEvent";
import { toast } from "react-hot-toast";
import { sanitizeMarkdown, sanitizePlainText } from "@/lib/inputSanitizer";
import { canEditWiki, isMemberAuthor } from "@/lib/access";
import { Breadcrumbs } from "@/components/layout/Breadcrumbs";
import MarkdownEditor from "@/components/content/MarkdownEditor";
import ConfirmDialog from "@/components/ui/ConfirmDialog";
import DraftResumeBanner from "@/components/ui/DraftResumeBanner";
import { useFormDraft } from "@/lib/drafts";

const CATEGORIES = ["SOPs", "Assessment Guides", "Past Reports", "Decisions", "Operations"];

// Autosave draft (retention audit TOP 5 #2): title/slug/category/content are
// saved to localStorage as typed and offered back with a Resume banner —
// never applied silently, cleared only on a successful save/submit.
type WikiDraft = {
  title: string;
  slug: string;
  category: string;
  content: string;
};

const WIKI_NEW_DRAFT_KEY = "imat_draft_wiki_new";

const isWikiDraftNonEmpty = (d: WikiDraft) =>
  [d.title, d.slug, d.content].some((v) => v.trim().length > 0);

function toSlug(value: string) {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9\s-]/g, "")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-");
}

export default function NewWikiPage() {
  const router = useRouter();
  const supabase = createSupabaseClient();

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [userId, setUserId] = useState<string | null>(null);
  const [canPublish, setCanPublish] = useState(false);

  const [title, setTitle] = useState("");
  const [slug, setSlug] = useState("");
  const [category, setCategory] = useState(CATEGORIES[0]);
  const [content, setContent] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [confirmCancel, setConfirmCancel] = useState(false);

  const draftValue = useMemo<WikiDraft>(
    () => ({ title, slug, category, content }),
    [title, slug, category, content],
  );
  const { pendingDraft, resumeDraft, discardDraft, clearDraft } = useFormDraft(
    WIKI_NEW_DRAFT_KEY,
    draftValue,
    isWikiDraftNonEmpty,
  );

  const resumeSavedDraft = () => {
    const data = resumeDraft();
    if (!data) return;
    setTitle(data.title);
    setSlug(data.slug);
    setCategory(data.category);
    setContent(data.content);
    toast.success("Draft restored.");
  };

  useEffect(() => {
    const setup = async () => {
      const {
        data: { session },
      } = await supabase.auth.getSession();

      if (!session?.user?.id) {
        router.replace("/login");
        return;
      }

      setUserId(session.user.id);

      const { data: profile } = await supabase
        .from("users")
        .select("role")
        .eq("id", session.user.id)
        .single();

      // Any member (except applicants, who are not members yet) can write.
      // Wiki editors publish directly; everyone else submits for approval.
      if (!profile || !isMemberAuthor(profile.role)) {
        toast.error("You are not allowed to create knowledge base entries.");
        router.replace("/dashboard/wiki");
        return;
      }

      setCanPublish(canEditWiki(profile.role));
      setLoading(false);
    };

    setup();
  }, [router, supabase]);

  const slugPreview = useMemo(() => toSlug(slug || title), [slug, title]);

  const handleSave = async (e: React.FormEvent, mode: "publish" | "submit" | "draft" = canPublish ? "publish" : "submit") => {
    e.preventDefault();
    if (!userId) return;

    const safeTitle = sanitizePlainText(title, 160);
    const safeSlug = sanitizePlainText(slugPreview, 160);
    const safeCategory = sanitizePlainText(category, 80);
    // Markdown, not plain text: sanitizeMarkdown keeps the line breaks, so
    // headings, lists and paragraphs survive the save (sanitizePlainText
    // stripped \n and flattened the whole body into one paragraph).
    const safeContent = sanitizeMarkdown(content, 20000);

    if (!safeTitle || !safeSlug) {
      setFormError("Title and slug are required.");
      toast.error("Title and slug are required.");
      return;
    }
    if (!safeContent) {
      setFormError("Write some content first — an empty page cannot be created.");
      toast.error("Write some content first — an empty page cannot be created.");
      return;
    }
    setFormError(null);

    setSaving(true);

    // RLS enforces the split server-side: only wiki editors (and approvers)
    // may insert a published row; everyone else may only insert draft/pending.
    const { data, error } = await supabase
      .from("wiki_pages")
      .insert({
        title: safeTitle,
        slug: safeSlug,
        category: safeCategory,
        author_id: userId,
        last_edited_by: userId,
        content_markdown: safeContent,
        status: mode === "publish" ? "published" : mode === "submit" ? "pending_approval" : "draft",
        submitted_by: mode === "submit" ? userId : null,
      })
      .select("id, slug")
      .single();

    if (error) {
      toast.error(error.message.includes("duplicate") ? "Slug already exists. Choose another one." : "Failed to create page.");
      setSaving(false);
      return;
    }

    if (mode === "submit") {
      try {
        await fetch("/api/approvals/notify", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ kind: "wiki", id: data?.id, mode: "submitted" }),
        });
      } catch (error) {
        console.warn("Approval notification failed.", error);
      }
    }

    await logActivityEvent(supabase, {
      eventType: mode === "submit" ? "wiki_submitted" : "wiki_created",
      entityType: "wiki_page",
      entityId: data?.id,
      title: mode === "submit" ? `Submitted wiki page for approval: ${safeTitle}` : `Created wiki page: ${safeTitle}`,
      actorId: userId,
      details: { slug: data?.slug, category: safeCategory },
      isRelevant: true,
    });

    toast.success(
      mode === "submit"
        ? "Submitted for approval. An owner or admin will review it before it goes live."
        : mode === "draft"
          ? "Draft saved."
          : "Knowledge page created."
    );
    clearDraft();
    // Land where the page now lives: a published page on its own detail
    // page, a draft or a submitted page on the drafts-filtered list so
    // the author sees it right away.
    router.push(
      mode === "publish"
        ? `/dashboard/wiki/${data.slug}`
        : mode === "submit"
          ? "/dashboard/wiki?mine=1&status=pending_approval"
          : "/dashboard/wiki?mine=1&status=draft",
    );
  };

  if (loading) {
    return <div className="p-10 flex justify-center"><Loader2 className="animate-spin text-primary" size={28} /></div>;
  }

  return (
    <div className="max-w-4xl mx-auto animate-in fade-in duration-500 pb-16">
      <Breadcrumbs className="mb-8" />

      <div className="mb-8">
        <h1 className="text-2xl md:text-3xl font-bold text-textDefault mb-2">Create Knowledge Page</h1>
        <p className="text-text2">Document decisions, procedures, and implementation notes for team continuity.</p>
      </div>

      <form onSubmit={handleSave} className="space-y-6 rounded-xl border border-soft bg-bg2 p-6 md:p-8">
        {pendingDraft && (
          <DraftResumeBanner
            savedAt={pendingDraft.savedAt}
            onResume={resumeSavedDraft}
            onDiscard={discardDraft}
          />
        )}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label htmlFor="wiki-title" className="block text-xs font-mono uppercase tracking-wider text-text3 mb-2">Title *</label>
            <input
              id="wiki-title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              maxLength={160}
              className="w-full rounded-lg border border-soft bg-bg px-4 py-3 text-textDefault focus:outline-none focus:border-primary"
              placeholder="e.g. Newsroom publishing runbook"
              required
            />
            <p className="mt-1 text-right text-xs text-text3">{title.length}/160</p>
          </div>
          <div>
            <label htmlFor="wiki-category" className="block text-xs font-mono uppercase tracking-wider text-text3 mb-2">Category</label>
            <select id="wiki-category" value={category} onChange={(e) => setCategory(e.target.value)} className="w-full rounded-lg border border-soft bg-bg px-4 py-3 text-textDefault focus:outline-none focus:border-primary">
              {CATEGORIES.map((item) => (
                <option key={item} value={item}>{item}</option>
              ))}
            </select>
          </div>
        </div>

        <div>
          <label htmlFor="wiki-slug" className="block text-xs font-mono uppercase tracking-wider text-text3 mb-2">Slug (optional)</label>
          <input
            id="wiki-slug"
            value={slug}
            onChange={(e) => setSlug(e.target.value)}
            className="w-full rounded-lg border border-soft bg-bg px-4 py-3 text-textDefault focus:outline-none focus:border-primary"
            placeholder="auto-generated-from-title"
          />
          <p className="mt-2 text-xs text-text3">Final slug: {slugPreview || "-"}</p>
        </div>

        <MarkdownEditor
          id="wiki-content"
          label="Content"
          value={content}
          onChange={setContent}
          placeholder="Write the context, decisions, and implementation notes here..."
          hint="Formatting: ## heading, **bold**, *italic*, - list, 1. numbered list, > quote, [text](https://…) link. Use the Image button to add a photo — type its caption right after upload."
        />
        <p className="mt-1 text-right text-xs text-text3">{content.length.toLocaleString()}/20,000 characters</p>
        {formError && (
          <p role="alert" className="mt-3 rounded-lg border border-danger/40 bg-danger/10 px-3 py-2 text-sm text-danger">
            {formError}
          </p>
        )}

        <div className="pt-2 flex flex-col sm:flex-row gap-3 sm:justify-end">
          <button
            type="button"
            onClick={() => {
              if (title.trim() || content.trim()) setConfirmCancel(true);
              else router.push("/dashboard/wiki");
            }}
            className="px-5 py-3 rounded-lg border border-soft text-text3 hover:text-textDefault hover:border-text3 text-center"
          >
            Cancel
          </button>
          <ConfirmDialog
            open={confirmCancel}
            title="Discard this page?"
            description="Your title and content are not saved yet. Leaving now throws them away."
            confirmLabel="Yes, discard"
            onConfirm={() => {
              setConfirmCancel(false);
              clearDraft();
              router.push("/dashboard/wiki");
            }}
            onClose={() => setConfirmCancel(false)}
          />
          <button type="button" onClick={(e) => void handleSave(e, "draft")} disabled={saving} className="px-5 py-3 rounded-lg border border-soft text-textDefault font-semibold hover:border-text3 transition-colors disabled:opacity-70">
            Save as draft
          </button>
          <button type="submit" disabled={saving} className="px-5 py-3 rounded-lg bg-primary hover:brightness-110 text-white font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-70">
            {saving ? <Loader2 size={16} className="animate-spin" /> : <PlusCircle size={16} />} {canPublish ? "Save Page" : "Submit for approval"}
          </button>
        </div>
        {!canPublish && (
          <p className="text-xs text-text3">Submitting sends your page to an owner or admin for approval — it only goes live once they approve it. A draft stays private until then.</p>
        )}
      </form>
    </div>
  );
}

