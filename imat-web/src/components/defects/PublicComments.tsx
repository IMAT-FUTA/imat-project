"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { EllipsisVertical, EyeOff, MessageSquare, Reply, Send, ThumbsDown, ThumbsUp, Trash2, X } from "lucide-react";
import { formatDistanceToNow } from "date-fns";
import { toast } from "react-hot-toast";
import { createSupabaseClient } from "@/lib/supabase/client";
import { isAdminOrOwner, isMemberAuthor } from "@/lib/access";
import { VISITOR_REACTOR_TOKEN_KEY } from "@/lib/commentReactions";
import { dropDeleteToken, loadDeleteTokens, saveDeleteToken } from "@/lib/commentDeleteTokens";
import { chunkCommentBody } from "@/lib/commentChunks";
import ConfirmDialog from "@/components/ui/ConfirmDialog";

export type PublicComment = {
  id: string;
  author_id: string | null;
  author_name: string | null;
  body: string;
  created_at: string;
  is_hidden: boolean;
  parent_comment_id: string | null;
  up: number;
  down: number;
  mine: "up" | "down" | null;
};

// Visitors get a stable reaction token in localStorage so their thumbs
// up / down survives reloads. Members are keyed by user id instead.
function getOrCreateReactorToken(): string {
  try {
    const existing = window.localStorage.getItem(VISITOR_REACTOR_TOKEN_KEY);
    if (existing) return existing;
    const next =
      typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? crypto.randomUUID()
        : `v-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
    window.localStorage.setItem(VISITOR_REACTOR_TOKEN_KEY, next);
    return next;
  } catch {
    return "";
  }
}

// Public comments on a defect: anyone can post with a display name, no
// account needed. The list shows the public thread only (is_public);
// member-discussion comments never appear here. Visibility is enforced
// server-side in the comments GET route: visitors see only visible
// comments, signed-in members see hidden ones too, marked as hidden.
// The thread reads oldest first, replies nested under their parent.
export default function PublicComments({ defectId }: { defectId: string }) {
  const [comments, setComments] = useState<PublicComment[]>([]);
  const [viewerId, setViewerId] = useState<string | null>(null);
  const [viewerRole, setViewerRole] = useState<string | null>(null);
  const [reactorToken, setReactorToken] = useState("");
  const [name, setName] = useState("");
  const [body, setBody] = useState("");
  const [posting, setPosting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [hideBusyId, setHideBusyId] = useState<string | null>(null);
  const [commentToDelete, setCommentToDelete] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  // Delete tokens this browser holds (commentId -> token), from
  // localStorage. A visitor only sees Delete in the menu for comments
  // they posted from this browser.
  const [deleteTokens, setDeleteTokens] = useState<Record<string, string>>({});
  // The kebab menu (⋮) open on one comment at a time.
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [replyTo, setReplyTo] = useState<{ id: string; authorName: string } | null>(null);
  const [replyBody, setReplyBody] = useState("");
  const [replyPosting, setReplyPosting] = useState(false);
  const [replyError, setReplyError] = useState<string | null>(null);
  const [reactBusyId, setReactBusyId] = useState<string | null>(null);
  const [highlightId, setHighlightId] = useState<string | null>(null);
  const highlightTimeout = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hashHandledRef = useRef(false);
  // Long bodies collapse to the first chunk; "Read more" reveals the
  // next chunk, "Show less" collapses back. Per-comment, component
  // state only — and shared with the tag-jump, which expands its
  // target to the full body at once.
  const [visibleChunks, setVisibleChunks] = useState<Record<string, number>>({});

  // Clicking a reply's "Replying to @name" tag jumps to the parent
  // comment: smooth scroll, centred, teal flash that fades after a
  // couple of seconds, and the URL hash becomes #comment-<id> so the
  // position is shareable. replaceState (not pushState) so each click
  // doesn't stack a history entry — there is no modal for Back to close
  // here, unlike the evidence anchor.
  const scrollToComment = useCallback(
    (commentId: string) => {
      const el = document.getElementById(`comment-${commentId}`);
      if (!el) return;
      // A jumped-to comment opens to its full body at once, not one chunk
      // at a time, so the reader sees what the tag pointed at.
      const target = comments.find((c) => c.id === commentId);
      if (target) {
        const total = chunkCommentBody(target.body).length;
        setVisibleChunks((prev) => ({ ...prev, [commentId]: total }));
      }
      el.scrollIntoView({ behavior: "smooth", block: "center" });
      setHighlightId(commentId);
      try {
        window.history.replaceState(null, "", `#comment-${commentId}`);
      } catch {
        // Hash update is a nicety; the scroll already happened.
      }
      if (highlightTimeout.current) clearTimeout(highlightTimeout.current);
      highlightTimeout.current = setTimeout(() => setHighlightId(null), 2500);
    },
    [comments],
  );

  useEffect(
    () => () => {
      if (highlightTimeout.current) clearTimeout(highlightTimeout.current);
    },
    [],
  );

  // Escape closes the open kebab menu; outside clicks close it via the
  // transparent backdrop rendered under the menu.
  useEffect(() => {
    if (!openMenuId) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpenMenuId(null);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [openMenuId]);

  const loadComments = async (token: string) => {
    try {
      const res = await fetch(
        `/api/defects/${encodeURIComponent(defectId)}/comments?reactorToken=${encodeURIComponent(token)}`,
      );
      const json = (await res.json().catch(() => null)) as { comments?: PublicComment[] } | null;
      if (!res.ok || !json?.comments) return;
      setComments(json.comments.filter((c) => c.body));
    } catch {
      // Keep whatever is already shown; a reload retries.
    }
  };

  useEffect(() => {
    const init = async () => {
      const token = getOrCreateReactorToken();
      setReactorToken(token);
      setDeleteTokens(loadDeleteTokens());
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
      await loadComments(token);
    };
    init();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [defectId]);

  const canHide = isMemberAuthor(viewerRole);
  const canDelete = (comment: PublicComment) =>
    viewerId !== null && (viewerId === comment.author_id || isAdminOrOwner(viewerRole));
  // A visitor can delete a comment they posted from this browser — the
  // token issued at post time is the only proof, and it lives here.
  const canDeleteWithToken = (comment: PublicComment) => Boolean(deleteTokens[comment.id]);
  const hasMenuActions = (comment: PublicComment) =>
    canDelete(comment) || canDeleteWithToken(comment) || canHide;

  const parentName = (comment: PublicComment) =>
    comments.find((c) => c.id === comment.parent_comment_id)?.author_name ?? null;

  // Arriving on the page with #comment-<id> in the URL jumps to that
  // comment and highlights it, same as clicking a reply tag. Runs once,
  // after the thread has loaded.
  useEffect(() => {
    if (hashHandledRef.current || comments.length === 0) return;
    hashHandledRef.current = true;
    const hash = window.location.hash;
    if (!hash.startsWith("#comment-")) return;
    const targetId = hash.slice("#comment-".length);
    if (targetId && comments.some((c) => c.id === targetId)) {
      requestAnimationFrame(() => scrollToComment(targetId));
    }
  }, [comments, scrollToComment]);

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
      const json = (await res.json().catch(() => null)) as { error?: string; comment?: PublicComment; deleteToken?: string } | null;
      if (!res.ok) {
        setFormError(json?.error ?? "Failed to post the comment.");
        return;
      }
      if (json?.comment) {
        setComments((prev) => [...prev, { ...json.comment, up: 0, down: 0, mine: null } as PublicComment]);
        // A visitor post returns a one-time delete token — keep it in
        // this browser so the kebab menu offers Delete on this comment.
        if (json.deleteToken) {
          const id = json.comment.id;
          const token = json.deleteToken;
          saveDeleteToken(id, token);
          setDeleteTokens((prev) => ({ ...prev, [id]: token }));
        }
      } else {
        await loadComments(reactorToken);
      }
      setBody("");
      toast.success("Comment posted.");
    } catch {
      setFormError("Failed to post the comment. Check your connection and try again.");
    } finally {
      setPosting(false);
    }
  };

  const submitReply = async () => {
    if (!replyTo) return;
    const cleanName = name.trim();
    const cleanBody = replyBody.trim();
    if (!cleanName || !cleanBody) {
      setReplyError("Enter your name and a reply to post.");
      return;
    }
    setReplyPosting(true);
    setReplyError(null);
    try {
      const res = await fetch(`/api/defects/${encodeURIComponent(defectId)}/comments`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: cleanName, body: cleanBody, parentId: replyTo.id }),
      });
      const json = (await res.json().catch(() => null)) as { error?: string; comment?: PublicComment; deleteToken?: string } | null;
      if (!res.ok) {
        setReplyError(json?.error ?? "Failed to post the reply.");
        return;
      }
      if (json?.comment) {
        setComments((prev) => [...prev, { ...json.comment, up: 0, down: 0, mine: null } as PublicComment]);
        if (json.deleteToken) {
          const id = json.comment.id;
          const token = json.deleteToken;
          saveDeleteToken(id, token);
          setDeleteTokens((prev) => ({ ...prev, [id]: token }));
        }
      } else {
        await loadComments(reactorToken);
      }
      setReplyBody("");
      setReplyTo(null);
      toast.success("Reply posted.");
    } catch {
      setReplyError("Failed to post the reply. Check your connection and try again.");
    } finally {
      setReplyPosting(false);
    }
  };

  const react = async (comment: PublicComment, type: "up" | "down") => {
    if (reactBusyId) return;
    const prev = { up: comment.up, down: comment.down, mine: comment.mine };
    const nextMine = comment.mine === type ? null : type;
    const nextUp = comment.up + (nextMine === "up" ? 1 : 0) - (comment.mine === "up" ? 1 : 0);
    const nextDown = comment.down + (nextMine === "down" ? 1 : 0) - (comment.mine === "down" ? 1 : 0);
    setComments((curr) =>
      curr.map((c) => (c.id === comment.id ? { ...c, up: nextUp, down: nextDown, mine: nextMine } : c)),
    );
    setReactBusyId(comment.id);
    try {
      const res = await fetch(
        `/api/defects/${encodeURIComponent(defectId)}/comments/${encodeURIComponent(comment.id)}/react`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ type, reactorToken }),
        },
      );
      const json = (await res.json().catch(() => null)) as {
        error?: string;
        up?: number;
        down?: number;
        mine?: "up" | "down" | null;
      } | null;
      if (!res.ok || json?.up === undefined || json?.down === undefined) {
        setComments((curr) =>
          curr.map((c) => (c.id === comment.id ? { ...c, ...prev } : c)),
        );
        toast.error(json?.error ?? "Failed to save your reaction.");
        return;
      }
      setComments((curr) =>
        curr.map((c) =>
          c.id === comment.id ? { ...c, up: json.up as number, down: json.down as number, mine: json.mine ?? null } : c,
        ),
      );
    } catch {
      setComments((curr) => curr.map((c) => (c.id === comment.id ? { ...c, ...prev } : c)));
      toast.error("Failed to save your reaction. Check your connection and try again.");
    } finally {
      setReactBusyId(null);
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
  // the Android in-app WebView. The delete goes through the API route,
  // which checks the signed-in author / owner / admin, or — for a
  // visitor — the delete token this browser holds for the comment.
  // Deleting a parent removes its replies too (DB cascade); the local
  // list drops them in the same step so the thread reads right away.
  const deleteComment = async (commentId: string) => {
    setDeleting(true);
    try {
      const token = deleteTokens[commentId] ?? null;
      const res = await fetch(
        `/api/defects/${encodeURIComponent(defectId)}/comments/${encodeURIComponent(commentId)}`,
        {
          method: "DELETE",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(token ? { deleteToken: token } : {}),
        },
      );
      const json = (await res.json().catch(() => null)) as { error?: string } | null;
      if (!res.ok) {
        toast.error(json?.error ?? "Failed to delete the comment.");
        return;
      }
      setCommentToDelete(null);
      setComments((prev) => prev.filter((c) => c.id !== commentId && c.parent_comment_id !== commentId));
      dropDeleteToken(commentId);
      setDeleteTokens((prev) => {
        const next = { ...prev };
        delete next[commentId];
        return next;
      });
      toast.success("Comment deleted.");
    } catch {
      toast.error("Failed to delete the comment.");
    } finally {
      setDeleting(false);
    }
  };

  const renderComment = (c: PublicComment, isReply: boolean) => {
    const replyParentName = isReply ? parentName(c) : null;
    const chunks = chunkCommentBody(c.body);
    const shown = Math.min(visibleChunks[c.id] ?? 1, chunks.length);
    const fullyShown = shown >= chunks.length;
    return (
    <div
      key={c.id}
      id={`comment-${c.id}`}
      className={`scroll-mt-24 rounded-lg border p-4 transition-colors duration-700 ${
        highlightId === c.id
          ? "border-primary/60 bg-primary/10 ring-2 ring-primary/60"
          : c.is_hidden
            ? "border-warning/40 bg-warning/5"
            : "border-soft bg-bg"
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
        <span className="flex items-center gap-1">
          <span className="text-xs text-text3" title={new Date(c.created_at).toLocaleString()}>
            {formatDistanceToNow(new Date(c.created_at), { addSuffix: true })}
          </span>
          {/* Comment actions live under a vertical 3-dot menu — no
              Delete/Hide button sits on the card. The menu only appears
              when this viewer has an action on this comment, so a
              visitor looking at other people's comments sees nothing. */}
          {hasMenuActions(c) && (
            <span className="relative">
              <button
                type="button"
                onClick={() => setOpenMenuId(openMenuId === c.id ? null : c.id)}
                aria-label="Comment options"
                aria-haspopup="menu"
                aria-expanded={openMenuId === c.id}
                className="inline-flex items-center rounded p-1 text-text3 transition-colors hover:bg-bg2 hover:text-primary"
              >
                <EllipsisVertical size={16} />
              </button>
              {openMenuId === c.id && (
                <>
                  <button
                    type="button"
                    aria-hidden="true"
                    tabIndex={-1}
                    onClick={() => setOpenMenuId(null)}
                    className="fixed inset-0 z-10 cursor-default"
                  />
                  <div
                    role="menu"
                    className="absolute right-0 z-20 mt-1 w-40 overflow-hidden rounded-lg border border-soft bg-bg py-1 shadow-lg"
                  >
                    {canHide && (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setOpenMenuId(null);
                          toggleHidden(c);
                        }}
                        disabled={hideBusyId === c.id}
                        className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs font-bold text-textDefault transition-colors hover:bg-bg2 disabled:opacity-50"
                      >
                        <EyeOff size={12} /> {c.is_hidden ? "Unhide" : "Hide"}
                      </button>
                    )}
                    {(canDelete(c) || canDeleteWithToken(c)) && (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setOpenMenuId(null);
                          setCommentToDelete(c.id);
                        }}
                        className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs font-bold text-danger transition-colors hover:bg-bg2"
                      >
                        <Trash2 size={12} /> Delete
                      </button>
                    )}
                  </div>
                </>
              )}
            </span>
          )}
        </span>
      </div>
      {isReply &&
        (c.parent_comment_id && replyParentName ? (
          <button
            type="button"
            onClick={() => scrollToComment(c.parent_comment_id as string)}
            className="mb-1 text-xs font-semibold text-primary underline decoration-primary/40 underline-offset-2 transition-colors hover:text-primary/80"
          >
            Replying to @{replyParentName}
          </button>
        ) : (
          <p className="mb-1 text-xs font-semibold text-text3">Replying to a removed comment</p>
        ))}
      <p className="whitespace-pre-wrap text-sm leading-relaxed text-text2">
        {chunks.slice(0, shown).join("")}
      </p>
      {chunks.length > 1 && (
        <button
          type="button"
          onClick={() =>
            setVisibleChunks((prev) => ({
              ...prev,
              [c.id]: fullyShown ? 1 : shown + 1,
            }))
          }
          className="mt-1 text-xs font-bold text-primary transition-colors hover:text-primary/80"
        >
          {fullyShown ? "Show less" : "Read more"}
        </button>
      )}
      <div className="mt-2 flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={() => {
            setReplyTo({ id: c.id, authorName: c.author_name ?? "Visitor" });
            setReplyError(null);
          }}
          className="inline-flex items-center gap-1 text-xs font-bold text-text3 transition-colors hover:text-primary"
        >
          <Reply size={12} /> Reply
        </button>
        {!c.is_hidden && (
          <>
            <button
              type="button"
              onClick={() => react(c, "up")}
              disabled={reactBusyId === c.id}
              aria-label="Thumbs up"
              title="Thumbs up"
              className={`inline-flex items-center gap-1 text-xs font-bold transition-colors disabled:opacity-50 ${
                c.mine === "up" ? "text-primary" : "text-text3 hover:text-primary"
              }`}
            >
              <ThumbsUp size={12} fill={c.mine === "up" ? "currentColor" : "none"} /> {c.up}
            </button>
            <button
              type="button"
              onClick={() => react(c, "down")}
              disabled={reactBusyId === c.id}
              aria-label="Thumbs down"
              title="Thumbs down"
              className={`inline-flex items-center gap-1 text-xs font-bold transition-colors disabled:opacity-50 ${
                c.mine === "down" ? "text-primary" : "text-text3 hover:text-primary"
              }`}
            >
              <ThumbsDown size={12} fill={c.mine === "down" ? "currentColor" : "none"} /> {c.down}
            </button>
          </>
        )}
      </div>
      {replyTo?.id === c.id && (
        <div className="mt-3 rounded-lg border border-soft bg-bg2 p-3">
          <div className="mb-2 flex items-center justify-between gap-2">
            <span className="text-xs font-bold text-primary">Replying to @{replyTo.authorName}</span>
            <button
              type="button"
              onClick={() => {
                setReplyTo(null);
                setReplyBody("");
                setReplyError(null);
              }}
              aria-label="Cancel reply"
              className="inline-flex items-center text-text3 transition-colors hover:text-primary"
            >
              <X size={14} />
            </button>
          </div>
          <input
            type="text"
            maxLength={50}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Your name"
            aria-label="Your name"
            className="mb-2 w-full rounded-lg border border-soft bg-bg p-3 text-sm text-textDefault placeholder-text3 focus:border-primary focus:outline-none"
          />
          <textarea
            rows={2}
            maxLength={1000}
            value={replyBody}
            onChange={(e) => setReplyBody(e.target.value)}
            placeholder={`Reply to ${replyTo.authorName}…`}
            className="w-full resize-none rounded-lg border border-soft bg-bg p-3 text-sm text-textDefault placeholder-text3 focus:border-primary focus:outline-none"
          />
          {replyError && (
            <p role="alert" className="mt-2 text-xs font-semibold text-danger">
              {replyError}
            </p>
          )}
          <div className="mt-2 flex items-center justify-between gap-3">
            <span className="text-xs text-text3">{replyBody.length}/1000</span>
            <button
              type="button"
              onClick={submitReply}
              disabled={replyPosting || !name.trim() || !replyBody.trim()}
              className="inline-flex items-center gap-2 rounded-lg bg-primary px-3 py-1.5 text-xs font-bold text-white transition-colors hover:brightness-110 disabled:opacity-50"
            >
              <Send size={12} /> {replyPosting ? "Posting…" : "Post reply"}
            </button>
          </div>
        </div>
      )}
    </div>
    );
  };

  const topLevel = comments.filter((c) => !c.parent_comment_id);
  const repliesFor = (parentId: string) =>
    comments.filter((c) => c.parent_comment_id === parentId);

  return (
    <div>
      <h2 className="mb-1 flex items-center gap-2 text-xs font-mono uppercase tracking-wider text-text3">
        <MessageSquare size={14} /> Public comments{comments.length > 0 ? ` (${comments.length})` : ""}
      </h2>
      <p className="mb-4 text-xs text-text3">
        Anyone can comment here — no account needed. Comments are public, so keep it about the
        issue. Members can hide comments that break the rules.
      </p>

      {/* Capped to ~5 threads: the list scrolls inside itself instead of
          pushing the page down as a defect gathers comments. Threads are
          variable height, so 560px shows about five typical ones; the
          comment form below stays put. scrollIntoView for #comment-<id>
          anchors still works — it scrolls this container too. */}
      {comments.length === 0 ? (
        <p className="rounded-lg border border-dashed border-soft bg-bg p-5 text-sm italic text-text3">
          No public comments yet — if you have seen this issue on campus, share what you know.
        </p>
      ) : (
        <div className="max-h-[560px] space-y-3 overflow-y-auto pr-1 scrollbar-thin">
          {topLevel.map((c) => {
            const replies = repliesFor(c.id);
            return (
              <div key={c.id} className="space-y-3">
                {renderComment(c, false)}
                {replies.length > 0 && (
                  <div className="ml-3 space-y-3 border-l-2 border-primary/30 pl-3 sm:ml-5 sm:pl-4">
                    {replies.map((r) => renderComment(r, true))}
                  </div>
                )}
              </div>
            );
          })}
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
