"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createSupabaseClient } from "@/lib/supabase/client";
import { logActivityEvent } from "@/lib/activity/logEvent";
import { sanitizeMarkdown, sanitizePlainText, sanitizeUrl } from "@/lib/inputSanitizer";
import { markdownToPlainText } from "@/lib/markdown";
import { parseVideoUrl } from "@/lib/video";
import { ANNOUNCEMENT_TOPICS } from "@/lib/announcements";
import { toast } from "react-hot-toast";
import { Check, Image as ImageIcon, Loader2, Save, Send, Trash2, FileText, Globe, Lock, AlertTriangle, Upload, Video, X } from "lucide-react";
import { Breadcrumbs } from "@/components/layout/Breadcrumbs";
import BackLink from "@/components/layout/BackLink";
import MarkdownEditor from "@/components/content/MarkdownEditor";
import DraftResumeBanner from "@/components/ui/DraftResumeBanner";
import { useFormDraft } from "@/lib/drafts";
import { uploadImageToCloudinary } from "@/lib/cloudinaryUpload";
import { approveAnnouncement, rejectAnnouncement, submitAnnouncementForApproval } from "../actions";

type Announcement = {
  id: string;
  slug: string | null;
  title: string;
  body: string;
  image_url: string | null;
  visibility: "public" | "members_only";
  published_at: string | null;
  updated_at: string;
  topic: string | null;
  excerpt: string | null;
  status: "draft" | "pending_approval" | "published" | null;
  video_url: string | null;
  author_id: string | null;
  review_note: string | null;
  author: { full_name: string | null } | null;
};

// Autosave draft (retention audit TOP 5 #2): unsaved edits are saved to
// localStorage as typed, keyed by the broadcast id, and offered back with a
// Resume banner — never applied silently, cleared only on a successful
// save/publish/submit. A draft that matches the saved broadcast is not one.
type NewsDraft = {
  title: string;
  topic: string;
  excerpt: string;
  body: string;
  imageUrl: string;
  videoUrl: string;
  visibility: "public" | "members_only";
};

export default function AnnouncementEditor({
  announcement,
  currentUserId,
  canDelete,
  isApprover,
  isAuthor,
}: {
  announcement: Announcement;
  currentUserId: string;
  canDelete: boolean;
  isApprover: boolean;
  isAuthor: boolean;
}) {
  const router = useRouter();
  const supabase = createSupabaseClient();
  const [title, setTitle] = useState(announcement.title);
  const [topic, setTopic] = useState(announcement.topic ?? "General");
  const [excerpt, setExcerpt] = useState(announcement.excerpt ?? "");
  const [body, setBody] = useState(announcement.body);
  const [imageUrl, setImageUrl] = useState(announcement.image_url ?? "");
  const [videoUrl, setVideoUrl] = useState(announcement.video_url ?? "");
  const [visibility, setVisibility] = useState<"public" | "members_only">(announcement.visibility);
  const [saving, setSaving] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
  const [isUploadingCover, setIsUploadingCover] = useState(false);
  const coverInputRef = useRef<HTMLInputElement | null>(null);

  // The saved broadcast, snapshotted from props: a draft only counts when
  // it differs from this, so reopening an untouched edit never shows a banner.
  const original = useMemo<NewsDraft>(
    () => ({
      title: announcement.title,
      topic: announcement.topic ?? "General",
      excerpt: announcement.excerpt ?? "",
      body: announcement.body,
      imageUrl: announcement.image_url ?? "",
      videoUrl: announcement.video_url ?? "",
      visibility: announcement.visibility,
    }),
    [announcement],
  );
  const draftValue = useMemo<NewsDraft>(
    () => ({ title, topic, excerpt, body, imageUrl, videoUrl, visibility }),
    [title, topic, excerpt, body, imageUrl, videoUrl, visibility],
  );
  const { pendingDraft, resumeDraft, discardDraft, clearDraft } = useFormDraft(
    `imat_draft_news_${announcement.id}`,
    draftValue,
    (d) =>
      (d.title.trim().length > 0 || d.body.trim().length > 0) &&
      (d.title !== original.title ||
        d.topic !== original.topic ||
        d.excerpt !== original.excerpt ||
        d.body !== original.body ||
        d.imageUrl !== original.imageUrl ||
        d.videoUrl !== original.videoUrl ||
        d.visibility !== original.visibility),
  );

  // Unsaved-changes warning (parity with the wiki editor): the same
  // dirty check that decides whether a draft exists also arms a
  // beforeunload warning, and the bottom Cancel button asks before
  // discarding edits. (In-app link navigation can't be intercepted in
  // App Router, so the Cancel dialog + beforeunload are the coverage.)
  const isDirty =
    title !== original.title ||
    topic !== original.topic ||
    excerpt !== original.excerpt ||
    body !== original.body ||
    imageUrl !== original.imageUrl ||
    videoUrl !== original.videoUrl ||
    visibility !== original.visibility;
  const [confirmCancel, setConfirmCancel] = useState(false);
  useEffect(() => {
    if (!isDirty) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [isDirty]);

  const handleCancel = () => {
    if (isDirty) {
      setConfirmCancel(true);
    } else {
      router.push("/dashboard/news");
    }
  };

  // Offer the draft only while the form still shows the saved broadcast —
  // once the author has started typing, the banner would be noise.
  const showDraftBanner =
    pendingDraft !== null &&
    (pendingDraft.data.title !== original.title ||
      pendingDraft.data.topic !== original.topic ||
      pendingDraft.data.excerpt !== original.excerpt ||
      pendingDraft.data.body !== original.body ||
      pendingDraft.data.imageUrl !== original.imageUrl ||
      pendingDraft.data.videoUrl !== original.videoUrl ||
      pendingDraft.data.visibility !== original.visibility);

  const resumeSavedDraft = () => {
    const data = resumeDraft();
    if (!data) return;
    setTitle(data.title);
    setTopic(data.topic);
    setExcerpt(data.excerpt);
    setBody(data.body);
    setImageUrl(data.imageUrl);
    setVideoUrl(data.videoUrl);
    setVisibility(data.visibility);
    toast.success("Draft restored.");
  };

  const video = videoUrl.trim() ? parseVideoUrl(videoUrl) : null;
  const videoInvalid = videoUrl.trim().length > 0 && !video;

  const handleCoverSelect = async (file: File | null) => {
    if (!file) return;
    setIsUploadingCover(true);
    try {
      const uploaded = await uploadImageToCloudinary(
        file,
        process.env.NEXT_PUBLIC_CLOUDINARY_UPLOAD_PRESET_ANNOUNCEMENTS,
      );
      setImageUrl(uploaded);
      toast.success("Cover image uploaded.");
    } catch (err) {
      toast.error(
        err instanceof Error && (err.message.startsWith("That file") || err.message.startsWith("That image"))
          ? err.message
          : "Cover upload failed. Check the Cloudinary preset or try again.",
      );
    } finally {
      setIsUploadingCover(false);
    }
  };

  // Validate + persist the form fields. Returns the saved values, or null
  // when validation/save fails (the error toast is already shown). The
  // Publish / Submit / Approve actions call this FIRST, so unsaved edits
  // are never discarded by acting on the stale saved row.
  const saveFormFields = async () => {
    const safeTitle = sanitizePlainText(title, 120);
    const safeTopic = ANNOUNCEMENT_TOPICS.includes(topic as (typeof ANNOUNCEMENT_TOPICS)[number]) ? topic : "General";
    const safeExcerpt = sanitizePlainText(excerpt, 200);
    const safeBody = sanitizeMarkdown(body, 20000);
    const safeImageUrl = sanitizeUrl(imageUrl.trim());
    const safeVideoUrl = video ? video.watchUrl : "";

    if (!safeTitle || !safeBody) {
      toast.error("Headline and body are required.");
      return null;
    }
    if (videoInvalid) {
      toast.error("That video link is not a YouTube or Vimeo URL.");
      return null;
    }

    const { error } = await supabase
      .from("announcements")
      .update({
        title: safeTitle,
        body: safeBody,
        image_url: safeImageUrl || null,
        visibility,
        topic: safeTopic,
        excerpt: safeExcerpt || null,
        video_url: safeVideoUrl || null,
      })
      .eq("id", announcement.id);

    if (error) {
      toast.error(error.message || "Failed to update announcement.");
      return null;
    }

    return {
      safeTitle,
      safeTopic,
      safeExcerpt,
      safeBody,
      safeImageUrl,
      safeVideoUrl,
      safeNotificationBody: markdownToPlainText(safeBody).slice(0, 180) || safeTitle,
    };
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);

    const saved = await saveFormFields();
    if (!saved) {
      setSaving(false);
      return;
    }
    const { safeTitle, safeNotificationBody } = saved;

    // Keep existing in-app rows in sync and fan out to newly eligible members.
    // Both run server-side: the old user-client notification writes silently
    // failed under RLS (see lib/announcements/notify.ts).
    if (announcement.status === "published") {
      try {
        await fetch("/api/approvals/notify", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            kind: "announcement",
            id: announcement.id,
            mode: "sync",
            title: safeTitle,
            body: safeNotificationBody,
          }),
        });
      } catch (error) {
        console.warn("Notification sync failed.", error);
      }
    }

    if (announcement.visibility !== visibility && visibility === "public" && announcement.status === "published") {
      try {
        const fanOutResponse = await fetch("/api/approvals/notify", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ kind: "announcement", id: announcement.id, mode: "fanout" }),
        });
        if (!fanOutResponse.ok) console.warn("Notification fan-out failed.", await fanOutResponse.text().catch(() => ""));
      } catch (error) {
        console.warn("Notification fan-out failed.", error);
      }

      try {
        const pushResponse = await fetch("/api/announcements/push", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ announcementId: announcement.id }),
        });

        if (!pushResponse.ok) {
          const payload = await pushResponse.text().catch(() => "");
          console.warn("Push delivery failed.", payload);
        }
      } catch (pushError) {
        console.warn("Push delivery failed.", pushError);
      }

      try {
        const emailResponse = await fetch("/api/announcements/email", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ announcementId: announcement.id }),
        });

        if (!emailResponse.ok) {
          const payload = await emailResponse.text().catch(() => "");
          console.warn("Announcement email delivery failed.", payload);
        }
      } catch (emailError) {
        console.warn("Announcement email delivery failed.", emailError);
      }
    }

    await logActivityEvent(supabase, {
      eventType: "announcement_updated",
      entityType: "announcement",
      entityId: announcement.id,
      title: `Updated broadcast: ${safeTitle}`,
      actorId: currentUserId,
      details: {
        slug: announcement.slug,
        visibility,
      },
      isRelevant: true,
    });

    toast.success("Broadcast updated.");
    clearDraft();
    router.replace(`/dashboard/news/${announcement.slug ?? announcement.id}`);
    router.refresh();
  };

  // Publishing a saved draft: same fan-out + push + email as a fresh publish.
  // Approvers only — enforced again by RLS and the notify route.
  const handlePublishDraft = async () => {
    if (announcement.status !== "draft" || !isApprover) return;

    // Save the form first — publishing the saved row would discard any
    // unsaved headline/body/image edits.
    setPublishing(true);
    const saved = await saveFormFields();
    if (!saved) {
      setPublishing(false);
      return;
    }

    const now = new Date().toISOString();

    const { error } = await supabase
      .from("announcements")
      .update({ status: "published", published_at: now, updated_at: now })
      .eq("id", announcement.id);

    if (error) {
      toast.error(error.message || "Failed to publish draft.");
      setPublishing(false);
      return;
    }

    // Fan-out runs server-side so the in-app rows cannot silently fail under RLS.
    try {
      const notifyResponse = await fetch("/api/approvals/notify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind: "announcement", id: announcement.id, mode: "fanout" }),
      });
      if (!notifyResponse.ok) console.warn("Notification fan-out failed.", await notifyResponse.text().catch(() => ""));
    } catch (error) {
      console.warn("Notification fan-out failed.", error);
    }

    try {
      const pushResponse = await fetch("/api/announcements/push", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ announcementId: announcement.id }),
      });
      if (!pushResponse.ok) console.warn("Push delivery failed.", await pushResponse.text().catch(() => ""));
    } catch (error) {
      console.warn("Push delivery failed.", error);
    }

    try {
      const emailResponse = await fetch("/api/announcements/email", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ announcementId: announcement.id }),
      });
      if (!emailResponse.ok) console.warn("Announcement email delivery failed.", await emailResponse.text().catch(() => ""));
    } catch (error) {
      console.warn("Announcement email delivery failed.", error);
    }

    await logActivityEvent(supabase, {
      eventType: "announcement_published",
      entityType: "announcement",
      entityId: announcement.id,
      title: `Published broadcast: ${saved.safeTitle}`,
      actorId: currentUserId,
      details: { slug: announcement.slug, visibility },
      isRelevant: true,
    });

    toast.success("Broadcast published!");
    clearDraft();
    router.replace(`/dashboard/news/${announcement.slug ?? announcement.id}`);
    router.refresh();
  };

  const handleSubmitForApproval = async () => {
    setPublishing(true);
    const saved = await saveFormFields();
    if (!saved) {
      setPublishing(false);
      return;
    }
    const formData = new FormData();
    formData.set("announcement_id", announcement.id);
    await submitAnnouncementForApproval(formData);
    clearDraft();
    setPublishing(false);
  };

  const handleApproveAndPublish = async () => {
    setPublishing(true);
    const saved = await saveFormFields();
    if (!saved) {
      setPublishing(false);
      return;
    }
    const formData = new FormData();
    formData.set("announcement_id", announcement.id);
    await approveAnnouncement(formData);
    clearDraft();
    setPublishing(false);
  };

  const handleDelete = async () => {
    if (!canDelete) {
      toast.error("You do not have permission to delete broadcasts.");
      return;
    }

    setDeleting(true);

    const { error } = await supabase.from("announcements").delete().eq("id", announcement.id);

    if (error) {
      toast.error(error.message || "Failed to delete announcement.");
      setDeleting(false);
      return;
    }

    await logActivityEvent(supabase, {
      eventType: "announcement_deleted",
      entityType: "announcement",
      entityId: announcement.id,
      title: `Deleted broadcast: ${announcement.title}`,
      actorId: currentUserId,
      details: {
        slug: announcement.slug,
      },
      isRelevant: true,
    });

    toast.success("Broadcast deleted.");
    clearDraft();
    router.push("/dashboard/news");
    router.refresh();
  };

  return (
    <div className="max-w-4xl mx-auto animate-in fade-in duration-500 pb-16">
      <BackLink href="/dashboard/news" label="News" className="mb-4" />
      <Breadcrumbs className="mb-8" />

      <div className="mb-8">
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center gap-2 rounded-full border border-soft bg-bg2 px-3 py-1 text-xs font-mono uppercase tracking-wider text-text3">
            <FileText size={14} /> Edit Broadcast
          </div>
          {announcement.status === "draft" && (
            <div className="inline-flex items-center gap-2 rounded-full border border-warning/40 bg-warning/10 px-3 py-1 text-xs font-mono uppercase tracking-wider text-warning">
              Draft — not published
            </div>
          )}
          {announcement.status === "pending_approval" && (
            <div className="inline-flex items-center gap-2 rounded-full border border-warning/40 bg-warning/10 px-3 py-1 text-xs font-mono uppercase tracking-wider text-warning">
              Pending approval
            </div>
          )}
        </div>
        <h1 className="text-3xl font-bold text-textDefault mb-2">{title.trim() || announcement.title}</h1>
        <p className="text-text2">Update the text, image, or visibility. The public link stays stable while timestamps and notifications are refreshed.</p>
        {announcement.status === "draft" && announcement.review_note && (
          <p className="mt-4 rounded-xl border border-warning/40 bg-warning/10 px-4 py-3 text-sm text-textDefault">
            <span className="font-semibold">Returned for changes: </span>
            {announcement.review_note}
          </p>
        )}
        {announcement.status === "pending_approval" && !isApprover && (
          <p className="mt-4 rounded-xl border border-soft bg-bg px-4 py-3 text-sm text-text2">
            Waiting for an owner or admin to review this. Your edits here stay in the queue — they will not publish on save.
          </p>
        )}
      </div>

      {announcement.status === "pending_approval" && isApprover && (
        <div className="mb-6 space-y-3 rounded-xl border border-warning/40 bg-warning/5 p-5">
          <p className="text-sm font-semibold text-textDefault">Waiting for your approval — publishing notifies members and sends the announcement email.</p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void handleApproveAndPublish()}
              disabled={publishing || saving}
              className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-white hover:brightness-110 transition-colors disabled:opacity-70"
            >
              {publishing ? <Loader2 size={16} className="animate-spin" /> : <Check size={16} />} Approve & publish
            </button>
            <p className="w-full text-xs text-text3">Your edits above are saved first, then the broadcast is published.</p>
          </div>
          <form action={rejectAnnouncement} className="space-y-2">
            <input type="hidden" name="announcement_id" value={announcement.id} />
            <label htmlFor="reject-note" className="block text-xs font-mono uppercase tracking-wider text-text3">
              Return for changes — short note for the author (required)
            </label>
            <textarea
              id="reject-note"
              name="review_note"
              required
              maxLength={500}
              rows={2}
              placeholder="e.g. Check the graduand total — the VC briefing says 4,212."
              className="field min-h-[56px] resize-y"
            />
            <button type="submit" className="inline-flex items-center gap-2 rounded-lg border border-danger/40 bg-danger/10 px-4 py-2 text-sm font-semibold text-danger hover:bg-danger/20 transition-colors">
              <X size={16} /> Reject — back to draft
            </button>
          </form>
        </div>
      )}

      <form onSubmit={handleSave} className="space-y-6 rounded-xl border border-soft bg-bg2 p-6 md:p-8">
        {showDraftBanner && pendingDraft && (
          <DraftResumeBanner
            savedAt={pendingDraft.savedAt}
            onResume={resumeSavedDraft}
            onDiscard={discardDraft}
          />
        )}
        <div>
          <label htmlFor="broadcast-headline" className="block text-xs font-mono uppercase tracking-wider text-text3 mb-2">Headline *</label>
          <input id="broadcast-headline" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} className="w-full rounded-lg border border-soft bg-bg px-4 py-3 text-textDefault focus:outline-none focus:border-primary" required />
          <p className="mt-1 text-right text-xs text-text3">{title.length}/120</p>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="broadcast-topic" className="block text-xs font-mono uppercase tracking-wider text-text3 mb-2">Topic</label>
            <select id="broadcast-topic" value={topic} onChange={(e) => setTopic(e.target.value)} className="w-full rounded-lg border border-soft bg-bg px-4 py-3 text-textDefault focus:outline-none focus:border-primary">
              {ANNOUNCEMENT_TOPICS.map((item) => (
                <option key={item} value={item}>{item}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="broadcast-excerpt" className="block text-xs font-mono uppercase tracking-wider text-text3 mb-2">Standfirst (short intro)</label>
            <input id="broadcast-excerpt" value={excerpt} onChange={(e) => setExcerpt(e.target.value)} placeholder="One or two sentences that sum up the story." maxLength={200} className="w-full rounded-lg border border-soft bg-bg px-4 py-3 text-textDefault focus:outline-none focus:border-primary" />
            <p className="mt-1 text-right text-xs text-text3">{excerpt.length}/200</p>
          </div>
        </div>

        <MarkdownEditor
          id="broadcast-body"
          label="Broadcast Body"
          value={body}
          onChange={setBody}
          minHeight={280}
          required
          hint="Formatting: ## heading, **bold**, *italic*, - list, 1. numbered list, > quote, [text](https://…) link. Use the Image button to add a photo — type its caption right after upload."
        />
        <p className="mt-1 text-right text-xs text-text3">{body.length.toLocaleString()}/20,000 characters</p>

        <div>
          <label className="block text-xs font-mono uppercase tracking-wider text-text3 mb-2">Cover Image</label>
          <div className="space-y-3">
            <input value={imageUrl} onChange={(e) => setImageUrl(e.target.value)} placeholder="https://... or upload one below" className="w-full rounded-lg border border-soft bg-bg px-4 py-3 text-textDefault focus:outline-none focus:border-primary" />
            <div className="flex flex-wrap items-center gap-3">
              <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-primary/40 bg-primary/10 px-3 py-2 text-xs font-semibold text-primary hover:bg-primary/20 transition-colors">
                <Upload size={14} /> {isUploadingCover ? "Uploading…" : "Upload cover"}
                <input
                  ref={coverInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/avif"
                  className="hidden"
                  onChange={(e) => {
                    void handleCoverSelect(e.target.files?.[0] ?? null);
                    e.target.value = "";
                  }}
                />
              </label>
              {imageUrl ? (
                <span className="inline-flex items-center gap-2 text-xs text-text3">
                  <ImageIcon size={14} /> Cover set
                </span>
              ) : null}
            </div>
            {imageUrl ? (
              <div className="overflow-hidden rounded-xl border border-soft bg-bg">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={imageUrl} alt="Cover preview" className="h-auto max-h-[40vh] w-full object-cover" />
              </div>
            ) : null}
          </div>
        </div>

        <div>
          <label className="mb-2 flex items-center gap-2 text-xs font-mono uppercase tracking-wider text-text3"><Video size={14} /> Video — YouTube or Vimeo link</label>
          <input value={videoUrl} onChange={(e) => setVideoUrl(e.target.value)} placeholder="e.g. https://www.youtube.com/watch?v=..." className="w-full rounded-lg border border-soft bg-bg px-4 py-3 text-textDefault focus:outline-none focus:border-primary" />
          {videoInvalid && <p className="mt-1.5 text-sm text-danger">That link is not a YouTube or Vimeo video URL.</p>}
          {video && (
            <div className="mt-3 overflow-hidden rounded-xl border border-soft bg-bg">
              <iframe
                src={video.embedUrl}
                title="Video preview"
                className="aspect-video w-full"
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                allowFullScreen
              />
            </div>
          )}
        </div>

        <div>
          <label className="block text-xs font-mono uppercase tracking-wider text-text3 mb-3">Visibility</label>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className={`flex cursor-pointer items-start gap-3 rounded-xl border p-4 transition-colors ${visibility === "public" ? "border-primary bg-primary/10" : "border-soft bg-bg hover:border-text3"}`}>
              <input type="radio" className="mt-1" checked={visibility === "public"} onChange={() => setVisibility("public")} />
              <div>
                <div className="flex items-center gap-2 font-semibold text-textDefault"><Globe size={16} /> Public</div>
                <div className="text-sm text-text3">Visible on the public newsroom page.</div>
              </div>
            </label>
            <label className={`flex cursor-pointer items-start gap-3 rounded-xl border p-4 transition-colors ${visibility === "members_only" ? "border-warning bg-warning/10" : "border-soft bg-bg hover:border-text3"}`}>
              <input type="radio" className="mt-1" checked={visibility === "members_only"} onChange={() => setVisibility("members_only")} />
              <div>
                <div className="flex items-center gap-2 font-semibold text-textDefault"><Lock size={16} /> Members only</div>
                <div className="text-sm text-text3">Only logged-in members can view this post.</div>
              </div>
            </label>
          </div>
        </div>

        <div className="flex flex-col gap-2 rounded-xl border border-soft bg-bg p-4 text-sm text-text3">
          <div>Published by {announcement.author?.full_name ?? "IMAT Official"}</div>
          {announcement.published_at && (
            <div>Published on {new Date(announcement.published_at).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}</div>
          )}
          <div>Updated on {new Date(announcement.updated_at).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}</div>
          <div>Slug: {announcement.slug ?? "not set yet"}</div>
        </div>

        <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-between sm:items-center pt-2">
          <div>
            {canDelete && (
              <button
                type="button"
                onClick={() => setIsDeleteModalOpen(true)}
                disabled={deleting || saving}
                className="inline-flex items-center gap-2 rounded-lg border border-danger/30 bg-danger/10 px-4 py-3 text-danger font-semibold hover:bg-danger/20 transition-colors disabled:opacity-70"
              >
                {deleting ? <Loader2 size={16} className="animate-spin" /> : <Trash2 size={16} />} Delete Broadcast
              </button>
            )}
          </div>

          <div className="flex flex-col sm:flex-row gap-3 sm:ml-auto">
            {announcement.status === "published" && visibility === "public" && (
              <Link href={`/newsroom/${announcement.slug ?? announcement.id}`} className="rounded-lg border border-soft px-4 py-3 text-center text-text3 hover:text-textDefault hover:border-text3 transition-colors">
                View public page
              </Link>
            )}
            {announcement.status === "draft" && isApprover && (
              <button
                type="button"
                onClick={() => void handlePublishDraft()}
                disabled={saving || publishing || deleting}
                className="inline-flex items-center justify-center gap-2 rounded-lg bg-accent px-5 py-3 font-semibold text-white hover:brightness-110 transition-colors disabled:opacity-70"
              >
                {publishing ? <Loader2 size={16} className="animate-spin" /> : <Send size={16} />} Publish Draft
              </button>
            )}
            {announcement.status === "draft" && !isApprover && isAuthor && (
              <button
                type="button"
                onClick={() => void handleSubmitForApproval()}
                disabled={saving || publishing || deleting}
                className="inline-flex items-center justify-center gap-2 rounded-lg bg-accent px-5 py-3 font-semibold text-white hover:brightness-110 transition-colors disabled:opacity-70"
              >
                {publishing ? <Loader2 size={16} className="animate-spin" /> : <Send size={16} />} Submit for approval
              </button>
            )}
            <button type="submit" disabled={saving || publishing || deleting} className="inline-flex items-center justify-center gap-2 rounded-lg bg-primary px-5 py-3 font-semibold text-white hover:brightness-110 transition-colors disabled:opacity-70">
              {saving ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />} Save Changes
            </button>
            <button
              type="button"
              onClick={handleCancel}
              disabled={saving || publishing || deleting}
              className="inline-flex items-center justify-center gap-2 rounded-lg border border-soft px-5 py-3 font-semibold text-text3 hover:border-text3 hover:text-textDefault transition-colors disabled:opacity-50"
            >
              Cancel
            </button>
          </div>
        </div>
      </form>

      {confirmCancel ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <button
            type="button"
            aria-label="Close unsaved-changes confirmation"
            onClick={() => setConfirmCancel(false)}
            className="absolute inset-0 bg-black/60 backdrop-blur-sm"
          />
          <div className="relative z-10 w-full max-w-md overflow-hidden rounded-xl border border-soft bg-bg2 shadow-2xl shadow-black/40">
            <div className="p-5">
              <h3 className="text-lg font-bold text-textDefault">Discard unsaved changes?</h3>
              <p className="mt-2 text-sm text-text2">
                You have unsaved edits to this broadcast. Leaving now will lose them — the autosaved draft is also cleared.
              </p>
            </div>
            <div className="flex flex-wrap justify-end gap-2 p-5">
              <button
                type="button"
                onClick={() => setConfirmCancel(false)}
                className="rounded-lg border border-soft px-4 py-2 text-sm font-semibold text-text3 hover:border-text3 hover:text-textDefault transition-colors"
              >
                Keep editing
              </button>
              <button
                type="button"
                onClick={() => {
                  clearDraft();
                  setConfirmCancel(false);
                  router.push("/dashboard/news");
                }}
                className="inline-flex items-center gap-2 rounded-lg bg-danger px-4 py-2 text-sm font-semibold text-white hover:brightness-110 transition"
              >
                Discard changes
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {isDeleteModalOpen ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <button
            type="button"
            aria-label="Close delete confirmation"
            onClick={() => !deleting && setIsDeleteModalOpen(false)}
            className="absolute inset-0 bg-black/60 backdrop-blur-sm"
          />

          <div className="relative z-10 w-full max-w-md overflow-hidden rounded-xl border border-danger/30 bg-bg2 shadow-2xl shadow-black/40">
            <div className="border-b border-soft bg-danger/5 p-5">
              <div className="flex items-start justify-between gap-3">
                <div className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-danger/30 bg-danger/15 text-danger">
                  <AlertTriangle size={18} />
                </div>
                <button
                  type="button"
                  onClick={() => !deleting && setIsDeleteModalOpen(false)}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-soft text-text3 hover:text-textDefault hover:border-text3 transition-colors disabled:opacity-50"
                  aria-label="Close"
                  disabled={deleting}
                >
                  <X size={14} />
                </button>
              </div>
              <h3 className="mt-4 text-lg font-bold text-textDefault">Delete broadcast?</h3>
              <p className="mt-2 text-sm text-text2">
                This will permanently remove <span className="font-semibold text-textDefault">{announcement.title}</span>.
                This action cannot be undone.
              </p>
            </div>

            <div className="flex flex-wrap justify-end gap-2 p-5">
              <button
                type="button"
                onClick={() => setIsDeleteModalOpen(false)}
                disabled={deleting}
                className="rounded-lg border border-soft px-4 py-2 text-sm font-semibold text-text3 hover:border-text3 hover:text-textDefault transition-colors disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={async () => {
                  await handleDelete();
                  setIsDeleteModalOpen(false);
                }}
                disabled={deleting}
                className="inline-flex items-center gap-2 rounded-lg border border-danger/40 bg-danger px-4 py-2 text-sm font-semibold text-white hover:brightness-110 transition disabled:opacity-70"
              >
                {deleting ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} />} Yes, delete
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}