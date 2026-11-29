"use client";

import { MouseEvent, useEffect, useMemo, useState } from "react";
import { createSupabaseClient } from "@/lib/supabase/client";
import { ChevronDown, History, Bell } from "lucide-react";
import { format } from "date-fns";
import Link from "next/link";
import { useRouter } from "next/navigation";
import FilterChips from "@/components/list/FilterChips";
import { markdownToPlainText } from "@/lib/markdown";

const GUEST_SEEN_STORAGE_KEY = "imat_news_seen_public_ids";

type Notification = {
  id: string;
  title: string;
  body: string;
  created_at: string;
  href?: string;
  is_read?: boolean;
  type?: string;
};

export default function NotificationsHistoryPanel() {
  const [supabase] = useState(() => createSupabaseClient());
  const router = useRouter();
  const [isOpen, setIsOpen] = useState(false);
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [loading, setLoading] = useState(true);
  const [recipientId, setRecipientId] = useState<string | null>(null);
  const [panelTitle, setPanelTitle] = useState("Notification History");
  const [panelLabel, setPanelLabel] = useState("Showing last 20 notifications");
  const [activeType, setActiveType] = useState("all");
  const unreadCount = notifications.filter((notif) => notif.is_read === false).length;

  // Signed-in members get a type filter (news vs system); guests see
  // public posts, which have no type.
  const typeCounts = useMemo(() => {
    const counts: Record<string, number> = {
      all: notifications.length,
      news_update: 0,
      system: 0,
    };
    for (const notif of notifications) {
      if (notif.type && counts[notif.type] !== undefined) counts[notif.type] += 1;
    }
    return counts;
  }, [notifications]);

  const visibleNotifications = useMemo(() => {
    let list = notifications;
    if (recipientId) {
      list = activeType === "all" ? list : list.filter((notif) => notif.type === activeType);
    } else if (activeType === "unread") {
      list = list.filter((notif) => notif.is_read === false);
    } else if (activeType === "read") {
      list = list.filter((notif) => notif.is_read !== false);
    }
    return list;
  }, [notifications, activeType, recipientId]);

  const loadGuestSeenIds = () => {
    if (typeof window === "undefined") return new Set<string>();

    const raw = window.localStorage.getItem(GUEST_SEEN_STORAGE_KEY);
    if (!raw) return new Set<string>();

    try {
      const parsed = JSON.parse(raw) as string[];
      return new Set(parsed);
    } catch {
      window.localStorage.removeItem(GUEST_SEEN_STORAGE_KEY);
      return new Set<string>();
    }
  };

  const saveGuestSeenIds = (seenIds: Set<string>) => {
    if (typeof window === "undefined") return;

    const ids = Array.from(seenIds).slice(-100);
    window.localStorage.setItem(GUEST_SEEN_STORAGE_KEY, JSON.stringify(ids));
  };

  useEffect(() => {
    const init = async () => {
      const { data } = await supabase.auth.getSession();

      if (!data.session) {
        const guestSeenIds = loadGuestSeenIds();

        const { data: publicNews, error } = await supabase
          .from("announcements")
          .select("id, slug, title, body, published_at")
          .eq("visibility", "public")
          .order("published_at", { ascending: false })
          .limit(20);

        if (!error) {
          setNotifications(
            (publicNews ?? []).map((item) => ({
              id: item.id,
              title: item.title,
              body: item.body,
              created_at: item.published_at,
              href: `/newsroom/${item.slug ?? item.id}`,
              is_read: guestSeenIds.has(item.id),
            }))
          );
        }

        setPanelTitle("News History");
        setPanelLabel("Showing last 20 public newsroom posts");
        setLoading(false);
        return;
      }

      setRecipientId(data.session.user.id);

      const { data: notifData, error } = await supabase
        .from("notifications")
        .select("id, title, body, created_at, href, is_read, type")
        .eq("recipient_id", data.session.user.id)
        .order("created_at", { ascending: false })
        .limit(20);

      if (!error) {
        setNotifications((notifData ?? []) as Notification[]);
      }

      setPanelTitle("Notification History");
      setPanelLabel("Showing last 20 notifications");

      setLoading(false);
    };

    void init();
  }, [supabase]);

  const handleNotificationClick = async (event: MouseEvent<HTMLAnchorElement>, notif: Notification) => {
    if (!notif.href || notif.href === "#") {
      return;
    }

    if (
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    ) {
      return;
    }

    event.preventDefault();

    if (recipientId && notif.is_read === false) {
      setNotifications((current) =>
        current.map((item) => (item.id === notif.id ? { ...item, is_read: true } : item))
      );

      await supabase
        .from("notifications")
        .update({ is_read: true, read_at: new Date().toISOString() })
        .eq("id", notif.id)
        .eq("recipient_id", recipientId);
    } else if (!recipientId && notif.is_read === false) {
      setNotifications((current) =>
        current.map((item) => (item.id === notif.id ? { ...item, is_read: true } : item))
      );

      const guestSeenIds = loadGuestSeenIds();
      guestSeenIds.add(notif.id);
      saveGuestSeenIds(guestSeenIds);
    }

    router.push(notif.href);
  };

  if (loading) {
    return null;
  }

  return (
    <div className="fixed bottom-4 right-4 z-40 max-w-[calc(100vw-2rem)] sm:bottom-6 sm:right-6 sm:max-w-sm">
      {!isOpen && (
        <button
          onClick={() => setIsOpen(true)}
          className="w-full flex items-center justify-center gap-2 rounded-full border border-primary/40 bg-primary/10 px-4 py-2.5 text-xs font-semibold text-primary hover:bg-primary/20 transition-colors shadow-lg sm:px-6 sm:py-3 sm:text-sm"
        >
          <History size={16} />
          History ({notifications.length})
          {unreadCount > 0 && (
            <span className="rounded-full bg-primary px-2 py-0.5 text-[10px] font-bold text-white">
              {unreadCount} unread
            </span>
          )}
        </button>
      )}

      {isOpen && (
        <div className="animate-in fade-in slide-in-from-bottom-4 flex max-h-[min(70dvh,32rem)] min-h-0 flex-col overflow-hidden rounded-xl border border-primary/30 bg-bg2 shadow-2xl">
          <div className="flex items-center justify-between gap-3 border-b border-borderDark bg-primary/5 px-6 py-4">
            <div className="flex items-center gap-2">
              <Bell size={18} className="text-primary" />
              <h3 className="font-bold text-textDefault">{panelTitle}</h3>
              <span className="rounded-full bg-bg3 px-2 py-1 text-xs text-text3">
                {notifications.length}
              </span>
            </div>
            <button
              onClick={() => setIsOpen(false)}
              className="rounded-lg p-1 transition-colors hover:bg-bg3"
              aria-label="Close"
            >
              <ChevronDown size={20} className="text-text3 rotate-180" />
            </button>
          </div>

          <div className="min-h-0 flex-1 divide-y divide-borderDark overflow-y-auto">
            <div className="px-6 pt-4">
              {recipientId ? (
                <FilterChips
                  chips={[
                    { id: "all", label: "All", count: typeCounts.all },
                    { id: "news_update", label: "News", count: typeCounts.news_update },
                    { id: "system", label: "System", count: typeCounts.system },
                  ]}
                  activeId={activeType}
                  onChange={setActiveType}
                  ariaLabel="Filter notifications by type"
                />
              ) : (
                <FilterChips
                  chips={[
                    { id: "all", label: "All", count: notifications.length },
                    { id: "unread", label: "Unread", count: unreadCount },
                    { id: "read", label: "Read", count: notifications.length - unreadCount },
                  ]}
                  activeId={activeType}
                  onChange={setActiveType}
                  ariaLabel="Filter history by read state"
                />
              )}
            </div>
            {visibleNotifications.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-8 px-4 text-text3">
                <Bell size={32} className="mb-2 opacity-50" />
                <p className="text-sm">No history yet</p>
              </div>
            ) : (
              visibleNotifications.map((notif) => {
                const body = (
                  <div className="flex items-start gap-3">
                    <div
                      className={`mt-2 h-2 w-2 flex-shrink-0 rounded-full ${
                        notif.is_read === false ? "bg-primary" : "bg-borderDark"
                      }`}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-start justify-between gap-2">
                        <h4 className="font-semibold text-sm text-textDefault transition-colors group-hover:text-primary line-clamp-2">
                          {notif.title}
                        </h4>
                        {notif.is_read === false && (
                          <span className="mt-0.5 rounded-full border border-primary/30 bg-primary/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-primary">
                            Unread
                          </span>
                        )}
                      </div>
                      <p className="mt-1 text-xs text-text3 line-clamp-2">
                        {markdownToPlainText(notif.body)}
                      </p>
                      <p className="mt-2 text-[10px] text-text3 opacity-70">
                        {format(new Date(notif.created_at), "MMM d, yyyy • h:mm a")}
                      </p>
                    </div>
                  </div>
                );
                // Items with no destination are plain text, not dead "#" links.
                if (!notif.href || notif.href === "#") {
                  return (
                    <div key={notif.id} className="block px-6 py-4">
                      {body}
                    </div>
                  );
                }
                return (
                  <Link
                    key={notif.id}
                    href={notif.href}
                    onClick={(event) => void handleNotificationClick(event, notif)}
                    className="group block cursor-pointer px-6 py-4 transition-colors hover:bg-bg3"
                  >
                    {body}
                  </Link>
                );
              })
            )}
          </div>

          <div className="border-t border-borderDark bg-bg3 px-6 py-3 text-center">
            <p className="text-xs text-text3">{panelLabel}</p>
          </div>
        </div>
      )}
    </div>
  );
}
