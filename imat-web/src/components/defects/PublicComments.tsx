"use client";

import { useEffect, useState } from "react";
import { EyeOff, MessageSquare, Send, Trash2 } from "lucide-react";
import { formatDistanceToNow } from "date-fns";
import { toast } from "react-hot-toast";
import { createSupabaseClient } from "@/lib/supabase/client";
import { isAdminOrOwner, isMemberAuthor } from "@/lib/access";
import ConfirmDialog from "@/components/ui/ConfirmDialog";

export type PublicComment = {
  id: string;
  author_id: string | null;
  author_name: string | null;
  body: string;
  created_at: string;
  is_hidden: boolean;
};

// Public comments on a defect: anyone can post with a display name, no
// account needed. The list shows the public thread only (is_public);
// member-discussion comments never appear here. Visibility is enforced
// by RLS: visitors see only visible comments, signed-in members see
// hidden ones too, marked as hidden. Newest first would bury the first
// reactions, so like the member discussion this thread reads oldest
// first.
export default function PublicComments({ defectId }: { defectId: string }) {
  const [comments, setComments] = useState<PublicComment[]>([]);
  const [viewerId, setViewerId] = useState<string | null>(null);
  const [viewerRole, setViewerRole] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [body, setBody] = useState("");
  const [posting, setPosting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [hideBusyId, setHideBusyId] = useState<string | null>(null);
  const [commentToDelete, setCommentToDelete] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadComments = async () => {
    const supabase = createSupabaseClient();
    const { data } = await supabase
      .from("defect_comments")
      .select("id, author_id, author_name, body, created_at, is_hidden")
      .eq("defect_id", defectId)
      .eq("is_public", true)
      .order("created_at", { ascending: true });
    setComments(((data ?? []) as PublicComment[]).filter((c) => c.body));
  };

  useEffect(() => {
    const init = async () => {
      const supabase = createSupabaseClient();
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (session?.user?.id) {
        setViewerId(session.user.id);
        const { data: profile } = await supabase
          .from("users")
          .select("role, full_name")
          .eq("id", session.user.id)
          .single();
        setViewerRole(profile?.role ?? null);
        if (profile?.full_name) setName(profile.full_name);
      }
      await loadComments();
    };
    init();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [defectId]);

  const canHide = isMemberAuthor(viewerRole);
  const canDelete = (comment: PublicComment) =>
    viewerId !== null && (viewerId === comment.author_id || isAdminOrOwner(viewerRole));

  const submitComment = async () => {
    const cleanName = name.trim();
    const cleanBody = body.trim();
    if (!cleanName || !cleanBody) {
      setFormError("Enter your name and a comment to post.");
      return;
    }
    setPosting(true);
    setFormError(null);
    try {
      const res = await fetch(`/api/defects/${encodeURIComponent(defectId)}/comments`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: cleanName, body: cleanBody }),
      });
      const json = (await res.json().catch(() => null)) as { error?: string; comment?: PublicComment } | null;
      if (!res.ok) {
        setFormError(json?.error ?? "Failed to post the comment.");
        return;
      }
      if (json?.comment) {
        setComments((prev) => [...prev, json.comment as PublicComment]);
      } else {
        await loadComments();
      }
      setBody("");
      toast.success("Comment posted.");
    } catch {
      setFormError("Failed to post the comment. Check your connection and try again.");
    } finally {
      setPosting(false);
    }
  };

  const toggleHidden = async (comment: PublicComment) => {
    setHideBusyId(comment.id);
    try {
      const res = await fetch(
        `/api/defects/${encodeURIComponent(defectId)}/comments/${encodeURIComponent(comment.id)}/hide`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ hidden: !comment.is_hidden }),
        },
      );
      const json = (await res.json().catch(() => null)) as { error?: string } | null;
      if (!res.ok) {
        toast.error(json?.error ?? "Failed to update the comment.");
        return;
      }
      setComments((prev) =>
        prev.map((c) => (c.id === comment.id ? { ...c, is_hidden: !comment.is_hidden } : c)),
      );
      toast.success(comment.is_hidden ? "Comment is visible again." : "Comment hidden.");
    } catch {
      toast.error("Failed to update the comment.");
    } finally {
      setHideBusyId(null);
    }
  };

  // Delete uses the in-app ConfirmDialog, NOT window.confirm: native
  // confirm() dialogs are suppressed in headless/cloud browsers and in
  // the Android in-app WebView. RLS allows the author or owner/admin.
  const deleteComment = async (commentId: string) => {
    setDeleting(true);
    const supabase = createSupabaseClient();
    const { error } = await supabase.from("defect_comments").delete().eq("id", commentId);
    if (error) {
      toast.error("Failed to delete the comment.");
    } else {
      setCommentToDelete(null);
      setComments((prev) => prev.filter((c) => c.id !== commentId));
      toast.success("Comment deleted.");
    }
    setDeleting(false);
  };

  return (
    <div>
      <h2 className="mb-1 flex items-center gap-2 text-xs font-mono uppercase tracking-wider text-text3">
        <MessageSquare size={14} /> Public comments{comments.length > 0 ? ` (${comments.length})` : ""}
      </h2>
      <p className="mb-4 text-xs text-text3">
        Anyone can comment here — no account needed. Comments are public, so keep it about the
        issue. Members can hide comments that break the rules.
      </p>

      {comments.length === 0 ? (
        <p className="rounded-lg border border-dashed border-soft bg-bg p-5 text-sm italic text-text3">
          No public comments yet — if you have seen this issue on campus, share what you know.
        </p>
      ) : (
        <div className="space-y-3">
          {comments.map((c) => (
            <div
              key={c.id}
              className={`rounded-lg border p-4 ${
                c.is_hidden ? "border-warning/40 bg-warning/5" : "border-soft bg-bg"
              }`}
            >
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <span className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-bold text-textDefault">{c.author_name ?? "Visitor"}</span>
                  {c.author_id && (
                    <span className="rounded border border-primary/30 bg-primary/10 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-primary">
                      Member
                    </span>
                  )}
                  {c.is_hidden && (
                    <span className="inline-flex items-center gap-1 rounded border border-warning/40 bg-warning/10 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-warning">
                      <EyeOff size={10} /> Hidden
                    </span>
                  )}
                </span>
                <span className="text-xs text-text3" title={new Date(c.created_at).toLocaleString()}>
                  {formatDistanceToNow(new Date(c.created_at), { addSuffix: true })}
                </span>
              </div>
              <p className="whitespace-pre-wrap text-sm leading-relaxed text-text2">{c.body}</p>
              {(canHide || canDelete(c)) && (
                <div className="mt-2 flex gap-3">
                  {canHide && (
                    <button
                      type="button"
                      onClick={() => toggleHidden(c)}
                      disabled={hideBusyId === c.id}
                      className="inline-flex items-center gap-1 text-xs font-bold text-text3 transition-colors hover:text-primary disabled:opacity-50"
                    >
                      <EyeOff size={12} /> {c.is_hidden ? "Unhide" : "Hide"}
                    </button>
                  )}
                  {canDelete(c) && (
                    <button
                      type="button"
                      onClick={() => setCommentToDelete(c.id)}
                      className="inline-flex items-center gap-1 text-xs font-bold text-text3 transition-colors hover:text-danger"
                    >
                      <Trash2 size={12} /> Delete
                    </button>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      <div className="mt-4 rounded-lg border border-soft bg-bg p-4">
        <label htmlFor="public-comment-name" className="mb-1 block text-xs font-bold uppercase tracking-wider text-text3">
          Your name
        </label>
        <input
          id="public-comment-name"
          type="text"
          maxLength={50}
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="e.g. Adaeze, 300L Engineering"
          className="w-full rounded-lg border border-soft bg-bg2 p-3 text-sm text-textDefault placeholder-text3 focus:border-primary focus:outline-none"
        />
        <label htmlFor="public-comment-body" className="mb-1 mt-3 block text-xs font-bold uppercase tracking-wider text-text3">
          Comment
        </label>
        <textarea
          id="public-comment-body"
          rows={3}
          maxLength={1000}
          value={body}
          onChange={(e) => setBody(e.target.value)}
          placeholder="Confirm the issue, add what you saw, or say whether it has been fixed…"
          className="w-full resize-none rounded-lg border border-soft bg-bg2 p-3 text-sm text-textDefault placeholder-text3 focus:border-primary focus:outline-none"
        />
        {formError && (
          <p role="alert" className="mt-2 text-xs font-semibold text-danger">
            {formError}
          </p>
        )}
        <div className="mt-3 flex items-center justify-between gap-3">
          <span className="text-xs text-text3">{body.length}/1000</span>
          <button
            type="button"
            onClick={submitComment}
            disabled={posting || !name.trim() || !body.trim()}
            className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-bold text-white transition-colors hover:brightness-110 disabled:opacity-50"
          >
            <Send size={14} /> {posting ? "Posting…" : "Post comment"}
          </button>
        </div>
      </div>

      <ConfirmDialog
        open={commentToDelete !== null}
        title="Delete this comment?"
        description="This removes the comment from the public page. This can't be undone."
        confirmLabel="Yes, delete"
        onConfirm={() => commentToDelete && deleteComment(commentToDelete)}
        onClose={() => setCommentToDelete(null)}
        busy={deleting}
      />
    </div>
  );
}
