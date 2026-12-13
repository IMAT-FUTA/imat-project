"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowRight,
  Bell,
  CheckCheck,
  ChevronDown,
  ChevronRight,
  ClipboardCheck,
  ClipboardList,
  Info,
  Megaphone,
  TriangleAlert,
} from "lucide-react";
import { format } from "date-fns";
import { usePathname, useRouter } from "next/navigation";
import { createSupabaseClient } from "@/lib/supabase/client";
import {
  markAllNotificationsRead,
  markNotificationRead,
} from "@/app/dashboard/notifications/actions";

type BellNotification = {
  id: string;
  title: string;
  body: string | null;
  created_at: string;
  href: string | null;
  is_read: boolean;
  type: string;
};

type GroupKey = "applications" | "approvals" | "defects" | "news" | "general";

const GROUP_ORDER: GroupKey[] = ["applications", "approvals", "defects", "news", "general"];

const GROUP_META: Record<GroupKey, { label: string; href: string | null; icon: typeof Bell }> = {
  applications: { label: "Applications", href: "/dashboard/applications", icon: ClipboardList },
  approvals: { label: "Approvals", href: "/dashboard/approvals", icon: ClipboardCheck },
  defects: { label: "Defects", href: "/dashboard/defects", icon: TriangleAlert },
  news: { label: "News", href: "/dashboard/news", icon: Megaphone },
  general: { label: "General", href: null, icon: Info },
};

/**
 * Which group a notification belongs to. The table carries no event
 * column, so the approval workflow is recognised by its fixed titles
 * ("Needs review: …", "Approved: …", "Returned for changes: …") and
 * everything else system-typed lands in General.
 */
function groupOf(notif: BellNotification): GroupKey {
  if (notif.type === "approval") return "applications";
  if (notif.type === "defect_update") return "defects";
  if (notif.type === "news_update") return "news";
  if (/^(Needs review:|Approved:|Returned for changes:)/.test(notif.title)) return "approvals";
  return "general";
}

/**
 * Dashboard notification bell. There was no bell in the dashboard header —
 * the only notification UI was the public newsroom's History panel. This
 * one is per-member: unread-count badge from the notifications table
 * (recipient_id = the signed-in user), a dropdown grouped by category with
 * summary counts ("Applications — 3 waiting") instead of one long scroll,
 * click-through where a link exists, and mark-one-read / mark-all-read.
 * Lightweight: it fetches on mount, on navigation, and when opened — no
 * realtime subscription. It lives in the dashboard header on every width,
 * including the mobile top bar — never inside the sidebar.
 */
export default function NotificationBell() {
  const [userId, setUserId] = useState<string | null>(null);
  const [notifications, setNotifications] = useState<BellNotification[]>([]);
  const [isOpen, setIsOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [openGroup, setOpenGroup] = useState<GroupKey | null>(null);
  const defaultOpenedRef = useRef(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const router = useRouter();
  const pathname = usePathname();

  const load = useCallback(async (ownerId: string) => {
    const supabase = createSupabaseClient();
    const { data, error } = await supabase
      .from("notifications")
      .select("id, title, body, created_at, href, is_read, type")
      .eq("recipient_id", ownerId)
      .order("created_at", { ascending: false })
      .limit(20);
    if (error) {
      // A failed fetch must not silently leave an empty badge: log it and
      // surface it in the panel instead of "No notifications yet".
      console.warn("Notification bell: failed to load notifications.", error);
      setLoadError(true);
      return;
    }
    setLoadError(false);
    if (data) setNotifications(data as unknown as BellNotification[]);
  }, []);

  useEffect(() => {
    let cancelled = false;
    const init = async () => {
      const supabase = createSupabaseClient();
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (cancelled) return;
      if (!session) {
        setLoading(false);
        return;
      }
      setUserId(session.user.id);
      await load(session.user.id);
      if (!cancelled) setLoading(false);
    };
    void init();
    return () => {
      cancelled = true;
    };
  }, [load]);

  // The layout persists across dashboard pages, so refresh the badge when
  // the member navigates (e.g. after publishing something).
  useEffect(() => {
    if (userId) void load(userId);
  }, [pathname, userId, load]);

  useEffect(() => {
    if (!isOpen) return;
    const onPointerDown = (event: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setIsOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [isOpen]);

  // While the panel is open the page behind must not scroll. Save and
  // restore the previous inline values — the mobile drawer has its own
  // body lock, so never assume they were empty. The dashboard <main> is
  // its own scroll container on desktop, so lock it too.
  useEffect(() => {
    if (!isOpen) return;
    const body = document.body;
    const root = document.documentElement;
    const main = document.querySelector("main");
    const prevBody = body.style.overflow;
    const prevRoot = root.style.overflow;
    const prevMain = main ? main.style.overflow : null;
    body.style.overflow = "hidden";
    root.style.overflow = "hidden";
    if (main) main.style.overflow = "hidden";
    return () => {
      body.style.overflow = prevBody;
      root.style.overflow = prevRoot;
      if (main && prevMain !== null) main.style.overflow = prevMain;
    };
  }, [isOpen]);

  const unreadCount = notifications.filter((notif) => !notif.is_read).length;

  // Grouped by category with summary counts, so the panel reads as a few
  // short rows ("Applications — 3 waiting") instead of one long scroll.
  // Groups with no items are hidden; groups with items but nothing unread
  // sit collapsed.
  const groups = useMemo(() => {
    const byKey = new Map<GroupKey, BellNotification[]>();
    for (const notif of notifications) {
      const key = groupOf(notif);
      const list = byKey.get(key) ?? [];
      list.push(notif);
      byKey.set(key, list);
    }
    return GROUP_ORDER.filter((key) => (byKey.get(key)?.length ?? 0) > 0).map((key) => {
      const items = byKey.get(key) as BellNotification[];
      return {
        key,
        items,
        unread: items.filter((item) => !item.is_read).length,
      };
    });
  }, [notifications]);

  // First load only: open the group with the most unread items, so the
  // panel shows something useful at a glance instead of only summaries.
  useEffect(() => {
    if (defaultOpenedRef.current) return;
    if (notifications.length === 0) return;
    defaultOpenedRef.current = true;
    let best: GroupKey | null = null;
    let bestUnread = 0;
    for (const group of groups) {
      if (group.unread > bestUnread) {
        bestUnread = group.unread;
        best = group.key;
      }
    }
    if (best) setOpenGroup(best);
  }, [notifications, groups]);

  const handleOpen = () => {
    const next = !isOpen;
    setIsOpen(next);
    if (next && userId) void load(userId);
  };

  const handleMarkAllRead = async () => {
    await markAllNotificationsRead();
    setNotifications((current) =>
      current.map((notif) => ({ ...notif, is_read: true })),
    );
  };

  const handleNotificationClick = async (notif: BellNotification) => {
    if (!notif.is_read) {
      setNotifications((current) =>
        current.map((item) =>
          item.id === notif.id ? { ...item, is_read: true } : item,
        ),
      );
      await markNotificationRead(notif.id);
    }
    setIsOpen(false);
    if (notif.href) router.push(notif.href);
  };

  if (loading || !userId) {
    return null;
  }

  return (
    <div ref={wrapRef} className="relative">
      <button
        type="button"
        onClick={handleOpen}
        aria-label={
          unreadCount > 0
            ? `Notifications, ${unreadCount} unread`
            : "Notifications"
        }
        aria-expanded={isOpen}
        className="btn-ghost btn-sm relative !px-2.5"
      >
        <Bell size={16} />
        {unreadCount > 0 && (
          <span className="absolute -right-0.5 -top-0.5 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-danger px-1 text-[10px] font-bold leading-none text-white">
            {unreadCount > 99 ? "99+" : unreadCount}
          </span>
        )}
      </button>

      {isOpen && (
        <>
          <div
            aria-hidden
            className="fixed inset-0 z-40 bg-black/40"
            onClick={() => setIsOpen(false)}
          />
          <div className="fixed inset-x-3 top-[4.5rem] z-50 flex max-h-[50dvh] min-h-0 flex-col overflow-hidden rounded-xl border border-soft bg-bg2 shadow-2xl md:absolute md:left-auto md:right-0 md:top-full md:mt-2 md:max-h-[70dvh] md:w-[min(92vw,22rem)]">
          <div className="flex items-center justify-between gap-3 border-b border-soft px-4 py-3">
            <div className="flex items-center gap-2">
              <Bell size={16} className="text-primary" />
              <h3 className="text-sm font-bold text-textDefault">Notifications</h3>
              <span className="rounded-full bg-bg3 px-2 py-0.5 text-xs text-text3">
                {notifications.length}
              </span>
            </div>
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={() => void handleMarkAllRead()}
                className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold text-primary transition-colors hover:bg-primary/10"
              >
                <CheckCheck size={14} /> Mark all read
              </button>
            )}
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
            {notifications.length === 0 ? (
              <div className="flex flex-col items-center justify-center px-4 py-10 text-text3">
                <Bell size={32} className="mb-2 opacity-50" />
                <p className="text-sm">
                  {loadError ? "Couldn't load notifications. Try reopening." : "No notifications yet"}
                </p>
              </div>
            ) : (
              groups.map((group) => {
                const meta = GROUP_META[group.key];
                const groupHref = meta.href;
                const Icon = meta.icon;
                const isOpen = openGroup === group.key;
                return (
                  <div key={group.key} className="border-b border-soft last:border-0">
                    <button
                      type="button"
                      onClick={() => setOpenGroup(isOpen ? null : group.key)}
                      aria-expanded={isOpen}
                      className="flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-bg3"
                    >
                      <Icon size={16} className="shrink-0 text-primary" />
                      <span className="min-w-0 flex-1 truncate text-sm font-bold text-textDefault">
                        {meta.label}
                      </span>
                      {group.unread > 0 ? (
                        <span className="shrink-0 rounded-full bg-primary px-2 py-0.5 text-[11px] font-bold text-white">
                          {group.key === "applications" || group.key === "approvals"
                            ? `${group.unread} waiting`
                            : `${group.unread} unread`}
                        </span>
                      ) : (
                        <span className="shrink-0 text-xs text-text3">{group.items.length} read</span>
                      )}
                      {isOpen ? (
                        <ChevronDown size={16} className="shrink-0 text-text3" />
                      ) : (
                        <ChevronRight size={16} className="shrink-0 text-text3" />
                      )}
                    </button>
                    {isOpen && (
                      <div>
                        {group.items.map((notif) => (
                          <button
                            key={notif.id}
                            type="button"
                            onClick={() => void handleNotificationClick(notif)}
                            className="block w-full cursor-pointer border-t border-soft px-4 py-3 text-left transition-colors hover:bg-bg3"
                          >
                            <div className="flex items-start gap-3">
                              <span
                                aria-hidden
                                className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${
                                  notif.is_read ? "bg-borderDark" : "bg-primary"
                                }`}
                              />
                              <span className="min-w-0 flex-1">
                                <span className="flex items-start justify-between gap-2">
                                  <span className="text-sm font-semibold leading-snug text-textDefault">
                                    {notif.title}
                                  </span>
                                  {!notif.is_read && (
                                    <span className="mt-0.5 shrink-0 rounded-full border border-primary/30 bg-primary/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-primary">
                                      Unread
                                    </span>
                                  )}
                                </span>
                                {notif.body && (
                                  <span className="mt-1 block text-xs text-text3 [display:-webkit-box] [-webkit-box-orient:vertical] [-webkit-line-clamp:2] overflow-hidden">
                                    {notif.body}
                                  </span>
                                )}
                                <span className="mt-1.5 block text-[10px] text-text3 opacity-70">
                                  {format(new Date(notif.created_at), "MMM d, yyyy • h:mm a")}
                                </span>
                              </span>
                            </div>
                          </button>
                        ))}
                        {groupHref && (
                          <button
                            type="button"
                            onClick={() => {
                              setIsOpen(false);
                              router.push(groupHref);
                            }}
                            className="flex w-full items-center justify-between border-t border-soft bg-bg3/50 px-4 py-2.5 text-xs font-semibold text-primary transition-colors hover:bg-bg3"
                          >
                            View all {meta.label.toLowerCase()}
                            <ArrowRight size={14} />
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
        </>
      )}
    </div>
  );
}
