"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronsDownUp,
  ChevronsUpDown,
  Mail,
  MailOpen,
  Reply,
  Search,
  Send,
  Trash2,
  Undo2,
} from "lucide-react";
import { toast } from "react-hot-toast";
import { format } from "date-fns";
import {
  deleteMessage,
  markMessageAsRead,
  markMessageAsResolved,
  markMessageAsUnread,
  markMessageAsUnresolved,
  sendContactReply,
} from "./actions";
import FilterChips from "@/components/list/FilterChips";
import MobileFilterPanel from "@/components/ui/MobileFilterPanel";
import ConfirmDialog from "@/components/ui/ConfirmDialog";
import DraftResumeBanner from "@/components/ui/DraftResumeBanner";
import EmptyState from "@/components/ui/EmptyState";
import { useFormDraft } from "@/lib/drafts";
import { useListUrlState } from "@/lib/useListUrlState";

export type ContactMessageRow = {
  id: string;
  name: string;
  email: string;
  purpose: string;
  subject: string;
  message: string;
  is_read: boolean;
  is_resolved: boolean;
  reply_text: string | null;
  replied_at: string | null;
  replied_by: string | null;
  replied_by_name: string | null;
  resolved_at: string | null;
  resolved_by: string | null;
  resolved_by_name: string | null;
  created_at: string;
};

const PURPOSE_LABELS: Record<string, string> = {
  partnership: "Partnership",
  media_inquiries: "Media Inquiries",
  infrastructure_related_concern: "Infrastructure Related Concern",
  meetings: "Meetings",
  contact_developer: "Contact Developer",
};

function formatPurpose(purpose: string) {
  return PURPOSE_LABELS[purpose] ?? purpose.replaceAll("_", " ");
}

/** In-app reply composer (owner/admin only). Sends via Resend and stores
 * the reply on the message; the sent reply then shows on the card.
 * A half-written reply is autosaved per message (retention audit TOP 5 #2)
 * and offered back with a Resume banner when the card is opened again. */
function ReplyComposer({ message }: { message: ContactMessageRow }) {
  const router = useRouter();
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const { pendingDraft, resumeDraft, discardDraft, clearDraft } = useFormDraft(
    `imat_draft_contact_reply_${message.id}`,
    text,
    (v) => v.trim().length > 0,
  );

  const resumeSavedDraft = () => {
    const data = resumeDraft();
    if (data !== null) setText(data);
  };

  async function onSend() {
    if (text.trim().length < 2 || sending) return;
    setSending(true);
    const formData = new FormData();
    formData.set("message_id", message.id);
    formData.set("reply", text);
    const result = await sendContactReply(formData);
    setSending(false);
    if (result.ok) {
      toast.success("Reply sent.");
      clearDraft();
      setText("");
      router.refresh();
    } else {
      toast.error(result.error ?? "The reply could not be sent.");
    }
  }

  return (
    <div className="mt-5 border-t border-soft pt-4">
      <label
        htmlFor={`reply-${message.id}`}
        className="mb-2 block text-xs font-semibold uppercase tracking-wider text-text3"
      >
        {message.reply_text ? "Send another reply" : "Reply"}
      </label>
      {pendingDraft && (
        <div className="mb-3">
          <DraftResumeBanner
            savedAt={pendingDraft.savedAt}
            onResume={resumeSavedDraft}
            onDiscard={discardDraft}
          />
        </div>
      )}
      <textarea
        id={`reply-${message.id}`}
        value={text}
        onChange={(event) => setText(event.target.value)}
        rows={4}
        maxLength={2000}
        placeholder={`Write a reply to ${message.name}…`}
        className="w-full rounded-lg border border-soft bg-bg p-3 text-sm text-textDefault placeholder-text3 focus:border-primary focus:outline-none"
      />
      <div className="mt-2 flex items-center gap-3">
        <button
          type="button"
          onClick={onSend}
          disabled={text.trim().length < 2 || sending}
          className="btn btn-primary btn-sm inline-flex items-center gap-1.5 disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Send size={14} /> {sending ? "Sending…" : "Send reply"}
        </button>
        <span className="text-xs text-text3">Sent from noreply@imat.codeflowx.dev</span>
      </div>
    </div>
  );
}

export default function ContactMessagesList({
  messages,
  isOwner,
  canReply,
}: {
  messages: ContactMessageRow[];
  isOwner: boolean;
  canReply: boolean;
}) {
  // Cards start collapsed so a long inbox is easy to scan — same pattern
  // as the applications page.
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());
  // Filter + search live in the URL (?filter=&q=) so Back, refresh, and a
  // shared link restore the inbox. Purposes are data-driven, so the filter
  // value is not validated against a fixed list.
  const [urlFilters, updateUrlFilters, resetUrlFilters] = useListUrlState({ filter: "all", q: "" });
  const activeFilter = urlFilters.filter;
  const setActiveFilter = (value: string) => updateUrlFilters({ filter: value });
  const query = urlFilters.q;
  const setQuery = (value: string) => updateUrlFilters({ q: value });
  const [pendingDelete, setPendingDelete] = useState<ContactMessageRow | null>(null);

  // Search first, then the chip — counts reflect the current search.
  const searched = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return messages;
    return messages.filter(
      (message) =>
        message.name.toLowerCase().includes(q) ||
        message.email.toLowerCase().includes(q) ||
        message.subject.toLowerCase().includes(q),
    );
  }, [messages, query]);

  // Purposes come from the whole inbox, not just the current search —
  // otherwise a search can hide the chip you need. Unread sits first.
  const purposes = useMemo(
    () => [...new Set(messages.map((message) => message.purpose))],
    [messages],
  );

  const counts = useMemo(() => {
    const result: Record<string, number> = { all: searched.length, unread: 0, open: 0, resolved: 0 };
    for (const message of searched) {
      result[message.purpose] = (result[message.purpose] ?? 0) + 1;
      if (!message.is_read) result.unread += 1;
      if (message.is_resolved) result.resolved += 1;
      else result.open += 1;
    }
    return result;
  }, [searched]);

  const visibleMessages = useMemo(() => {
    if (activeFilter === "all") return searched;
    if (activeFilter === "unread") return searched.filter((message) => !message.is_read);
    if (activeFilter === "open") return searched.filter((message) => !message.is_resolved);
    if (activeFilter === "resolved") return searched.filter((message) => message.is_resolved);
    return searched.filter((message) => message.purpose === activeFilter);
  }, [searched, activeFilter]);

  const toggleExpanded = (id: string) => {
    setExpandedIds((current) => {
      const next = new Set(current);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const expandAll = () => {
    setExpandedIds(new Set(visibleMessages.map((message) => message.id)));
  };

  const collapseAll = () => {
    setExpandedIds(new Set());
  };

  // "Next unread": jump to the next unread message in the visible list,
  // expanding it so the reviewer can work the inbox top to bottom.
  const unreadCount = visibleMessages.filter((message) => !message.is_read).length;
  const goToNextUnread = () => {
    const next = visibleMessages.find((message) => !message.is_read);
    if (!next) {
      toast.success("No unread messages.");
      return;
    }
    setExpandedIds((current) => new Set(current).add(next.id));
    requestAnimationFrame(() => {
      document.getElementById(`contact-message-${next.id}`)?.scrollIntoView({ block: "start" });
    });
  };

  // A DEF- reference mentioned in the subject or body links straight to
  // that defect — the message is usually about one. Without one, an
  // infrastructure concern links to a tracker search on the subject.
  const defectIdFor = (message: ContactMessageRow) => {
    const match = `${message.subject} ${message.message}`.match(/DEF-[0-9A-Fa-f]{6}/);
    return match ? match[0].toUpperCase() : null;
  };

  if (messages.length === 0) {
    return (
    <EmptyState
      icon={Mail}
      title="No contact messages yet"
      body="Messages sent through the public contact form will show up here."
    />
  );
  }

  return (
    <>
      <MobileFilterPanel
        badge={
          (activeFilter !== "all" ? 1 : 0) +
          (query.trim() ? 1 : 0)
        }
        summary={
          <span className="text-xs font-normal text-text3">
            {visibleMessages.length} shown
          </span>
        }
      >
      <div className="mb-4">
        <FilterChips
          chips={[
            { id: "all", label: "All", count: counts.all },
            { id: "unread", label: "Unread", count: counts.unread },
            { id: "open", label: "Open", count: counts.open },
            { id: "resolved", label: "Resolved", count: counts.resolved },
            ...purposes.map((purpose) => ({
              id: purpose,
              label: formatPurpose(purpose),
              count: counts[purpose] ?? 0,
            })),
          ]}
          activeId={activeFilter}
          onChange={setActiveFilter}
          ariaLabel="Filter messages by purpose"
        />
      </div>
      <div className="relative mb-4">
        <Search
          size={16}
          className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-text3"
        />
        <input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search by name, email, or subject…"
          aria-label="Search by name, email, or subject"
          className="w-full rounded-lg border border-soft bg-bg p-3 pl-9 text-textDefault placeholder-text3 focus:border-primary focus:outline-none"
        />
      </div>
      </MobileFilterPanel>

      {visibleMessages.length === 0 ? (
        <EmptyState
          icon={Search}
          title="No messages match"
          body="Try a different search or purpose filter."
          action={
            <button
              type="button"
              onClick={() => resetUrlFilters()}
              className="text-sm font-semibold text-primary hover:underline"
            >
              Clear filters
            </button>
          }
        />
      ) : (
      <>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <button type="button" onClick={expandAll} aria-label="Expand all" title="Expand all" className="btn btn-outline btn-sm">
          <ChevronsUpDown size={15} /> <span className="hidden sm:inline">Expand all</span>
        </button>
        <button type="button" onClick={collapseAll} aria-label="Collapse all" title="Collapse all" className="btn btn-outline btn-sm">
          <ChevronsDownUp size={15} /> <span className="hidden sm:inline">Collapse all</span>
        </button>
        {unreadCount > 0 && (
          <button type="button" onClick={goToNextUnread} aria-label={`Next unread message, ${unreadCount} unread`} title="Next unread" className="btn btn-outline btn-sm">
            <ArrowRight size={15} /> <span className="hidden sm:inline">Next unread ({unreadCount})</span>
          </button>
        )}
        <span className="ml-auto text-xs font-mono text-text3">
          {visibleMessages.length} message{visibleMessages.length === 1 ? "" : "s"}
        </span>
      </div>

      <div className="space-y-4">
        {visibleMessages.map((message) => {
          const isExpanded = expandedIds.has(message.id);
          const linkedDefectId = defectIdFor(message);
          return (
            <article key={message.id} id={`contact-message-${message.id}`} className="glass-panel rounded-xl overflow-hidden scroll-mt-24">
              <button
                type="button"
                onClick={() => toggleExpanded(message.id)}
                aria-expanded={isExpanded}
                className="flex w-full items-center gap-3 px-4 py-4 text-left transition-colors hover:bg-bg3/60 sm:px-5"
              >
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center rounded-full border border-soft bg-bg px-2.5 py-1 text-[10px] font-mono uppercase tracking-wider text-text3">
                      {formatPurpose(message.purpose)}
                    </span>
                    {!message.is_read && (
                      <span className="inline-flex items-center rounded-full border border-primary/30 bg-primary/10 px-2.5 py-1 text-[10px] font-mono uppercase tracking-wider text-primary">
                        New
                      </span>
                    )}
                    {message.is_resolved && (
                      <span className="inline-flex items-center gap-1 rounded-full border border-success/30 bg-success/10 px-2.5 py-1 text-[10px] font-mono uppercase tracking-wider text-success">
                        <CheckCircle2 size={10} /> Resolved
                      </span>
                    )}
                    {message.reply_text && !message.is_resolved && (
                      <span className="inline-flex items-center rounded-full border border-soft bg-bg px-2.5 py-1 text-[10px] font-mono uppercase tracking-wider text-text3">
                        Replied
                      </span>
                    )}
                  </span>
                  <span className="mt-1.5 block font-bold text-textDefault break-words">{message.subject}</span>
                  <span className="mt-0.5 flex flex-wrap gap-x-4 gap-y-0.5 text-xs text-text2">
                    <span className="font-semibold text-textDefault break-words">{message.name}</span>
                    <span>{format(new Date(message.created_at), "MMM d, yyyy 'at' h:mm a")}</span>
                  </span>
                </span>
                <ChevronDown
                  size={18}
                  className={`shrink-0 text-text3 transition-transform ${isExpanded ? "rotate-180" : ""}`}
                />
              </button>

              {isExpanded && (
                <div className="border-t border-soft px-4 py-5 sm:px-5 md:px-6">
                  <p className="text-sm text-text2">
                    <span className="font-semibold text-textDefault">From: </span>
                    {message.name}{" "}
                    <a href={`mailto:${message.email}`} className="font-semibold text-primary hover:underline break-all">
                      {message.email}
                    </a>
                  </p>
                  <p className="mt-3 whitespace-pre-wrap break-words text-sm text-text2">
                    {message.message}
                  </p>

                  <div className="mt-3 flex flex-wrap gap-3">
                    {linkedDefectId ? (
                      <a
                        href={`/dashboard/defects/${linkedDefectId}`}
                        className="text-sm font-semibold text-primary hover:underline"
                      >
                        View defect {linkedDefectId} →
                      </a>
                    ) : message.purpose === "infrastructure_related_concern" ? (
                      <a
                        href={`/issues?q=${encodeURIComponent(message.subject)}`}
                        className="text-sm font-semibold text-primary hover:underline"
                      >
                        Search the tracker →
                      </a>
                    ) : null}
                  </div>

                  {message.reply_text && (
                    <div className="mt-4 rounded-lg border border-primary/20 bg-primary/5 px-4 py-3">
                      <p className="text-xs font-semibold text-textDefault">
                        Reply sent{" "}
                        {message.replied_at
                          ? format(new Date(message.replied_at), "MMM d, yyyy 'at' h:mm a")
                          : ""}
                        {message.replied_by_name ? ` by ${message.replied_by_name}` : ""}
                      </p>
                      <p className="mt-2 whitespace-pre-wrap break-words text-sm text-text2">
                        {message.reply_text}
                      </p>
                    </div>
                  )}

                  {message.is_resolved && (
                    <p className="mt-3 text-xs text-text3">
                      Resolved{" "}
                      {message.resolved_at
                        ? format(new Date(message.resolved_at), "MMM d, yyyy 'at' h:mm a")
                        : ""}
                      {message.resolved_by_name ? ` by ${message.resolved_by_name}` : ""}
                    </p>
                  )}

                  {canReply && <ReplyComposer message={message} />}

                  <div className="mt-4 flex flex-wrap gap-2">
                    <a
                      href={`mailto:${message.email}?subject=${encodeURIComponent(`Re: ${message.subject}`)}`}
                      aria-label="Reply by email"
                      title="Reply by email"
                      className="inline-flex items-center gap-1.5 rounded-lg border border-primary/40 bg-primary/10 px-3 py-1.5 text-xs font-semibold text-primary transition-colors hover:bg-primary/20"
                    >
                      <Reply size={14} /> <span className="hidden sm:inline">Reply by email</span>
                    </a>
                    {message.is_read ? (
                      <form action={markMessageAsUnread}>
                        <input type="hidden" name="message_id" value={message.id} />
                        <button
                          type="submit"
                          aria-label="Mark unread"
                          title="Mark unread"
                          className="inline-flex items-center gap-1.5 rounded-lg border border-soft px-3 py-1.5 text-xs font-semibold text-text3 transition-colors hover:border-primary/40 hover:text-primary"
                        >
                          <Mail size={14} /> <span className="hidden sm:inline">Mark unread</span>
                        </button>
                      </form>
                    ) : (
                      <form action={markMessageAsRead}>
                        <input type="hidden" name="message_id" value={message.id} />
                        <button
                          type="submit"
                          aria-label="Mark read"
                          title="Mark read"
                          className="inline-flex items-center gap-1.5 rounded-lg border border-soft px-3 py-1.5 text-xs font-semibold text-text3 transition-colors hover:border-primary/40 hover:text-primary"
                        >
                          <MailOpen size={14} /> <span className="hidden sm:inline">Mark read</span>
                        </button>
                      </form>
                    )}
                    {message.is_resolved ? (
                      <form action={markMessageAsUnresolved}>
                        <input type="hidden" name="message_id" value={message.id} />
                        <button
                          type="submit"
                          aria-label="Reopen message"
                          title="Reopen"
                          className="inline-flex items-center gap-1.5 rounded-lg border border-soft px-3 py-1.5 text-xs font-semibold text-text3 transition-colors hover:border-primary/40 hover:text-primary"
                        >
                          <Undo2 size={14} /> <span className="hidden sm:inline">Reopen</span>
                        </button>
                      </form>
                    ) : (
                      <form action={markMessageAsResolved}>
                        <input type="hidden" name="message_id" value={message.id} />
                        <button
                          type="submit"
                          aria-label="Mark resolved"
                          title="Mark resolved"
                          className="inline-flex items-center gap-1.5 rounded-lg border border-soft px-3 py-1.5 text-xs font-semibold text-text3 transition-colors hover:border-primary/40 hover:text-primary"
                        >
                          <CheckCircle2 size={14} /> <span className="hidden sm:inline">Mark resolved</span>
                        </button>
                      </form>
                    )}
                    {isOwner && (
                      <button
                        type="button"
                        onClick={() => setPendingDelete(message)}
                        aria-label="Delete message"
                        title="Delete"
                        className="inline-flex items-center gap-1.5 rounded-lg border border-danger/30 px-3 py-1.5 text-xs font-semibold text-danger transition-colors hover:bg-danger/10"
                      >
                        <Trash2 size={14} /> <span className="hidden sm:inline">Delete</span>
                      </button>
                    )}
                  </div>
                </div>
              )}
            </article>
          );
        })}
      </div>
      </>
      )}
      <ConfirmDialog
        open={pendingDelete !== null}
        title="Delete this message?"
        description={
          pendingDelete
            ? `This will permanently remove the message “${pendingDelete.subject}” from ${pendingDelete.name}.`
            : ""
        }
        confirmLabel="Yes, delete"
        onConfirm={async () => {
          if (!pendingDelete) return;
          const formData = new FormData();
          formData.set("message_id", pendingDelete.id);
          setPendingDelete(null);
          await deleteMessage(formData);
        }}
        onClose={() => setPendingDelete(null)}
      />
    </>
  );
}
