"use client";

import { useMemo, useState } from "react";
import { ChevronDown, Mail, MailOpen, Reply, Search, Trash2 } from "lucide-react";
import { format } from "date-fns";
import { deleteMessage, markMessageAsRead, markMessageAsUnread } from "./actions";
import FilterChips from "@/components/list/FilterChips";
import ConfirmDialog from "@/components/ui/ConfirmDialog";
import EmptyState from "@/components/ui/EmptyState";

export type ContactMessageRow = {
  id: string;
  name: string;
  email: string;
  purpose: string;
  subject: string;
  message: string;
  is_read: boolean;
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

export default function ContactMessagesList({
  messages,
  isOwner,
}: {
  messages: ContactMessageRow[];
  isOwner: boolean;
}) {
  // Cards start collapsed so a long inbox is easy to scan — same pattern
  // as the applications page.
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());
  const [activeFilter, setActiveFilter] = useState("all");
  const [query, setQuery] = useState("");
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
    const result: Record<string, number> = { all: searched.length, unread: 0 };
    for (const message of searched) {
      result[message.purpose] = (result[message.purpose] ?? 0) + 1;
      if (!message.is_read) result.unread += 1;
    }
    return result;
  }, [searched]);

  const visibleMessages = useMemo(() => {
    if (activeFilter === "all") return searched;
    if (activeFilter === "unread") return searched.filter((message) => !message.is_read);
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
      <div className="mb-4">
        <FilterChips
          chips={[
            { id: "all", label: "All", count: counts.all },
            { id: "unread", label: "Unread", count: counts.unread },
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

      {visibleMessages.length === 0 ? (
        <EmptyState
          icon={Search}
          title="No messages match"
          body="Try a different search or purpose filter."
          action={
            <button
              type="button"
              onClick={() => {
                setQuery("");
                setActiveFilter("all");
              }}
              className="text-sm font-semibold text-primary hover:underline"
            >
              Clear filters
            </button>
          }
        />
      ) : (
      <>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <button type="button" onClick={expandAll} className="btn btn-outline btn-sm">
          Expand all
        </button>
        <button type="button" onClick={collapseAll} className="btn btn-outline btn-sm">
          Collapse all
        </button>
        <span className="ml-auto text-xs font-mono text-text3">
          {visibleMessages.length} message{visibleMessages.length === 1 ? "" : "s"}
        </span>
      </div>

      <div className="space-y-4">
        {visibleMessages.map((message) => {
          const isExpanded = expandedIds.has(message.id);
          return (
            <article key={message.id} className="glass-panel rounded-xl overflow-hidden">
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

                  <div className="mt-4 flex flex-wrap gap-2">
                    <a
                      href={`mailto:${message.email}?subject=${encodeURIComponent(`Re: ${message.subject}`)}`}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-primary/40 bg-primary/10 px-3 py-1.5 text-xs font-semibold text-primary transition-colors hover:bg-primary/20"
                    >
                      <Reply size={14} /> Reply by email
                    </a>
                    {message.is_read ? (
                      <form action={markMessageAsUnread}>
                        <input type="hidden" name="message_id" value={message.id} />
                        <button
                          type="submit"
                          className="inline-flex items-center gap-1.5 rounded-lg border border-soft px-3 py-1.5 text-xs font-semibold text-text3 transition-colors hover:border-primary/40 hover:text-primary"
                        >
                          <Mail size={14} /> Mark unread
                        </button>
                      </form>
                    ) : (
                      <form action={markMessageAsRead}>
                        <input type="hidden" name="message_id" value={message.id} />
                        <button
                          type="submit"
                          className="inline-flex items-center gap-1.5 rounded-lg border border-soft px-3 py-1.5 text-xs font-semibold text-text3 transition-colors hover:border-primary/40 hover:text-primary"
                        >
                          <MailOpen size={14} /> Mark read
                        </button>
                      </form>
                    )}
                    {isOwner && (
                      <button
                        type="button"
                        onClick={() => setPendingDelete(message)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-danger/30 px-3 py-1.5 text-xs font-semibold text-danger transition-colors hover:bg-danger/10"
                      >
                        <Trash2 size={14} /> Delete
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
