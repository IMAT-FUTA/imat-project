"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createSupabaseClient } from "@/lib/supabase/client";
import { usePathname, useRouter } from "next/navigation";
import Link from "next/link";
import { LayoutDashboard, Users, Map, MapPin, BookOpen, LogOut, FileText, BarChart2, Megaphone, Activity, Menu, X, User, Share2, ClipboardList, Mail, Clock, UserPlus, ClipboardCheck, CalendarDays, Home, PanelLeftClose, PanelLeftOpen, Plus } from "lucide-react";
import Image from "next/image";
import optimizeCloudinaryUrl from "@/lib/cloudinary";
import { toast } from "react-hot-toast";
import { OfflineBanner } from "@/components/OfflineBanner";
import { Navbar } from "@/components/layout/Navbar";
import { SkipLink } from "@/components/layout/SkipLink";
import { Footer } from "@/components/layout/Footer";
import { AnimatePresence, motion } from "framer-motion";
import { canApproveContent, canManageSocialLinks, canReviewApplications, isAdminOrOwner, isMemberAuthor } from "@/lib/access";
import ThemeToggle from "@/components/ThemeToggle";
import NotificationBell from "@/components/dashboard/NotificationBell";
import { DashboardShellSkeleton, PublicListSkeleton } from "@/components/ui/skeleton";

type UserProfile = {
  id: string;
  email: string;
  full_name: string;
  role: string;
  avatar_url?: string | null;
};

async function waitForBrowserSession(supabase: ReturnType<typeof createSupabaseClient>) {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const {
      data: { session },
    } = await supabase.auth.getSession();

    if (session) {
      return session;
    }

    await new Promise((resolve) => window.setTimeout(resolve, 100));
  }

  return null;
}

// The dashboard sidebar + header, shared by the members-only dashboard
// and by the sidebar-linked public pages (/portal/analytics, /issues,
// /map, /evidence, /newsroom).
//
// requireAuth=true (default, /dashboard): no session means redirect to
// /login. requireAuth=false (public pages): a signed-in member gets the
// full shell, a signed-out visitor gets the page exactly as before —
// no redirect, no sign-in wall, no delay while a session is awaited.
export default function DashboardShell({
  children,
  requireAuth = true,
}: {
  children: React.ReactNode;
  requireAuth?: boolean;
}) {
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [hasSession, setHasSession] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  // Desktop sidebar: a collapsed icon rail by default. The toggle pins it
  // open; the choice persists per device, so the sidebar stays exactly
  // how the member left it. Hovering an icon in the rail shows a small
  // label popup next to it — the sidebar itself never opens on hover.
  // The only time it opens on its own is right after sign-in (the login
  // page sets the session flag) — so a new member sees the labels, and
  // the toggle, once before it settles to the rail.
  const [sidebarPinned, setSidebarPinned] = useState(false);
  const sidebarExpanded = sidebarPinned;
  // Floating label next to the hovered rail icon: { label, centreY }.
  const [hoveredNav, setHoveredNav] = useState<{ label: string; centreY: number } | null>(null);

  // Hover props for a rail item: show its name in the floating popup
  // while the rail is collapsed; nothing when the sidebar is open (the
  // names are already visible inline).
  const navTipProps = (label: string) =>
    sidebarExpanded
      ? {}
      : {
          onMouseEnter: (e: React.MouseEvent<HTMLElement>) => {
            const rect = e.currentTarget.getBoundingClientRect();
            setHoveredNav({ label, centreY: rect.top + rect.height / 2 });
          },
          onMouseLeave: () => setHoveredNav(null),
        };

  useEffect(() => {
    try {
      const intro = window.sessionStorage.getItem("imat:sidebar-intro");
      if (intro) {
        window.sessionStorage.removeItem("imat:sidebar-intro");
        setSidebarPinned(true);
        window.localStorage.setItem("imat:sidebar-expanded", "1");
        return;
      }
      setSidebarPinned(window.localStorage.getItem("imat:sidebar-expanded") === "1");
    } catch {
      // Storage unavailable — the sidebar just stays collapsed.
    }
  }, []);

  const toggleSidebar = useCallback(() => {
    setSidebarPinned((current) => {
      const next = !current;
      try {
        window.localStorage.setItem("imat:sidebar-expanded", next ? "1" : "0");
      } catch {
        // Storage unavailable — the toggle still works for this visit.
      }
      return next;
    });
  }, []);
  const [pendingCounts, setPendingCounts] = useState({ news: 0, evidence: 0, wiki: 0, reports: 0 });
  // The four "waiting on you" queues that had no count anywhere:
  // submitted applications, unread contact messages, failed email sends,
  // volunteer entries pending verification. Real counts from the same
  // tables the pages already query, shown only to roles that can act.
  const [queueCounts, setQueueCounts] = useState({ applications: 0, contactUnread: 0, emailFailed: 0, volunteerPending: 0 });
  const router = useRouter();
  const supabase = useMemo(() => createSupabaseClient(), []);
  const pathname = usePathname();
  const mainRef = useRef<HTMLElement | null>(null);
  // Scroll position per dashboard page, so returning to a list lands
  // where the member left it instead of at the top. The main column is
  // the scroll container on desktop; the window scrolls on phones, so
  // both are saved and restored.
  const prevPathRef = useRef<string | null>(null);

  // Send a signed-out member to /login with ?next= so they land back on
  // the page they were trying to open after signing in, instead of
  // always landing on dashboard home.
  const redirectToLogin = useCallback(() => {
    const destination = `${window.location.pathname}${window.location.search}`;
    router.replace(`/login?next=${encodeURIComponent(destination)}`);
  }, [router]);

  // On desktop the main column is its own scroll container (the window does
  // not scroll). Save the outgoing page's position and restore the incoming
  // page's saved one — a list the member scrolled down returns to the same
  // spot instead of the top. A page never visited before starts at 0.
  // The restore is re-applied once after a short delay: list content loads
  // after the shell, so an immediate restore can clamp to a still-short page.
  useEffect(() => {
    const main = mainRef.current;
    const prev = prevPathRef.current;
    const readSaved = (): Record<string, { main: number; win: number }> => {
      try {
        return JSON.parse(sessionStorage.getItem("imat:dashboard-scroll") ?? "{}") as Record<
          string,
          { main: number; win: number }
        >;
      } catch {
        return {};
      }
    };
    if (prev && prev !== pathname) {
      try {
        const saved = readSaved();
        saved[prev] = { main: main?.scrollTop ?? 0, win: window.scrollY };
        sessionStorage.setItem("imat:dashboard-scroll", JSON.stringify(saved));
      } catch {
        // Private mode / full storage: scroll just starts at the top.
      }
    }
    prevPathRef.current = pathname;
    const restore = () => {
      const saved = readSaved()[pathname];
      const top = saved?.main ?? 0;
      if (main) main.scrollTo({ top });
      if (saved?.win) window.scrollTo(0, saved.win);
    };
    restore();
    const timer = window.setTimeout(restore, 500);
    return () => window.clearTimeout(timer);
  }, [pathname]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    document.body.style.overflow = menuOpen ? "hidden" : "";
    return () => {
      document.body.style.overflow = "";
    };
  }, [menuOpen]);

  useEffect(() => {
    let cancelled = false;

    const fetchUser = async () => {
      // Members-only pages wait for the session to be restored after
      // sign-in; public pages must not delay visitors, so they take one
      // quick look and render bare when there is no session.
      const session = requireAuth
        ? await waitForBrowserSession(supabase)
        : (await supabase.auth.getSession()).data.session;
      if (!session) {
        if (requireAuth && !cancelled) {
          redirectToLogin();
        }
        if (!cancelled) {
          setHasSession(false);
          setLoading(false);
        }
        return;
      }
      if (!cancelled) {
        setHasSession(true);
      }

      // A member deactivated, graduated or still unconfirmed while
      // signed in must be signed out here too — otherwise the profile
      // lookup below finds no row (RLS only exposes active members)
      // and the dev fallback would wrongly treat them as an admin.
      try {
        const statusRes = await fetch("/api/auth/member-status");
        const statusPayload = await statusRes.json().catch(() => ({}));
        if (
          statusRes.ok &&
          (statusPayload.status === "inactive" ||
            statusPayload.status === "graduated" ||
            statusPayload.status === "pending")
        ) {
          await supabase.auth.signOut();
          if (!cancelled) {
            if (requireAuth) {
              redirectToLogin();
            } else {
              // On a public page they simply become a visitor again.
              setHasSession(false);
              setLoading(false);
            }
          }
          return;
        }
      } catch {
        // A failed status check must not lock anyone out — the login
        // page already enforces the block on sign-in.
      }

      // Fetch member profile details using the auth ID
      const { data, error } = await supabase
        .from("users")
        .select("*")
        .eq("id", session.user.id)
        .single();

      if (cancelled) return;

      if (data && !error) {
        setProfile(data);
      } else {
        // Fallback for new unlinked users during development
        setProfile({ id: session.user.id, email: session.user.email!, full_name: "Admin", role: "admin" });
      }
      setLoading(false);
    };
    fetchUser();

    return () => {
      cancelled = true;
    };
  }, [router, supabase, requireAuth, redirectToLogin]);

  // Pending-approval counts for approvers, plus the four "waiting on
  // you" queue counts. Refetched on navigation (the layout persists
  // across dashboard pages). Contact-unread is for every member (any
  // member can mark a message read); the other three are owner/admin
  // work, so they are only fetched — and only shown — for those roles.
  useEffect(() => {
    if (!profile) {
      setPendingCounts({ news: 0, evidence: 0, wiki: 0, reports: 0 });
      setQueueCounts({ applications: 0, contactUnread: 0, emailFailed: 0, volunteerPending: 0 });
      return;
    }
    let cancelled = false;
    const loadCounts = async () => {
      const isApprover = canApproveContent(profile.role);
      const isReviewer = canReviewApplications(profile.role);
      const isOwnerOrAdmin = isAdminOrOwner(profile.role);
      const [news, evidence, wiki, reports, applications, contactUnread, emailFailed, volunteerPending] =
        await Promise.all([
          isApprover
            ? supabase.from("announcements").select("id", { count: "exact", head: true }).eq("status", "pending_approval")
            : Promise.resolve({ count: 0 as number | null }),
          isApprover
            ? supabase.from("evidence_gallery").select("id", { count: "exact", head: true }).eq("status", "pending_approval")
            : Promise.resolve({ count: 0 as number | null }),
          isApprover
            ? supabase.from("wiki_pages").select("id", { count: "exact", head: true }).eq("status", "pending_approval")
            : Promise.resolve({ count: 0 as number | null }),
          isApprover
            ? supabase.from("reports").select("id", { count: "exact", head: true }).eq("status", "pending_approval")
            : Promise.resolve({ count: 0 as number | null }),
          isReviewer
            ? supabase.from("applications").select("id", { count: "exact", head: true }).eq("status", "submitted")
            : Promise.resolve({ count: 0 as number | null }),
          supabase.from("contact_messages").select("id", { count: "exact", head: true }).eq("is_read", false),
          isOwnerOrAdmin
            ? supabase.from("email_logs").select("id", { count: "exact", head: true }).eq("status", "failed")
            : Promise.resolve({ count: 0 as number | null }),
          isOwnerOrAdmin
            ? supabase.from("volunteer_logs").select("id", { count: "exact", head: true }).is("verified_at", null)
            : Promise.resolve({ count: 0 as number | null }),
        ]);
      if (!cancelled) {
        setPendingCounts({
          news: news.count ?? 0,
          evidence: evidence.count ?? 0,
          wiki: wiki.count ?? 0,
          reports: reports.count ?? 0,
        });
        setQueueCounts({
          applications: applications.count ?? 0,
          contactUnread: contactUnread.count ?? 0,
          emailFailed: emailFailed.count ?? 0,
          volunteerPending: volunteerPending.count ?? 0,
        });
      }
    };
    void loadCounts();
    return () => {
      cancelled = true;
    };
  }, [profile, pathname, supabase]);

  const handleLogout = async () => {
    await supabase.auth.signOut();
    toast.success("Logged out successfully");
    router.push("/login");
    router.refresh();
  };

  if (loading) {
    // While the session check runs, show a skeleton shaped like the
    // shell that is coming — the plain centered spinner used to be the
    // only thing on the page here. The auth flow is unchanged: this
    // branch still waits for getSession() before deciding sidebar vs
    // top bar; only the visual changed. "Loading…" survives only as
    // an aria-label inside the skeletons, never as visible text.
    if (!requireAuth) {
      return (
        <div className="flex min-h-screen flex-col">
          <SkipLink />
          <Navbar />
          <div className="flex-grow" id="main-content">
            <PublicListSkeleton />
          </div>
          <Footer />
        </div>
      );
    }
    return <DashboardShellSkeleton />;
  }

  // Public page, signed-out visitor: the standard public top bar and
  // footer, from this same session check — SiteShell renders no chrome
  // on portal routes, so a stale cookie can no longer leave a visitor
  // with neither the sidebar nor the top bar.
  if (!requireAuth && !hasSession) {
    return (
      <div className="flex min-h-screen flex-col">
        <SkipLink />
        <Navbar />
        <main className="flex-grow" id="main-content">{children}</main>
        <Footer />
      </div>
    );
  }

  const initials = (profile?.full_name || profile?.email || "M").slice(0, 1).toUpperCase();

  const isActiveNavItem = (href: string) => {
    if (href === "/dashboard") return pathname === href;
    return pathname === href || pathname.startsWith(`${href}/`);
  };

  // `expanded` is the desktop sidebar state (pinned or hovered); the
  // phone slide-over always passes true, so its labels never collapse.
  const navItemClassName = (itemHref: string, baseClasses: string, expanded: boolean) => {
    const active = isActiveNavItem(itemHref);
    const activeClasses = active
      ? "bg-accent/12 text-accent ring-1 ring-accent/35"
      : baseClasses;

    return `relative flex items-center gap-3 rounded-lg py-3 text-sm font-bold transition-colors ${expanded ? "px-4" : "justify-center px-2"} ${activeClasses}`;
  };

  // Count badge: inline after the label when expanded; a small badge on
  // the icon's corner when the rail is collapsed.
  const navBadge = (badge: number | undefined, expanded: boolean) =>
    badge ? (
      <span
        className={
          expanded
            ? "ml-auto inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-warning px-1.5 text-[11px] font-bold text-black"
            : "absolute right-1 top-1 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-warning px-1 text-[10px] font-bold text-black"
        }
      >
        {badge}
      </span>
    ) : null;

  // The Public Portal links are plain links, not navItems — give them the
  // same active treatment so the current page is highlighted when a member
  // is on a sidebar-linked public page.
  const portalLinkClassName = (href: string, expanded: boolean) => {
    const active = isActiveNavItem(href);
    return `relative flex items-center gap-3 rounded-md py-3 text-sm font-medium transition-colors ${expanded ? "px-4" : "justify-center px-2"} ${
      active
        ? "bg-accent/12 text-accent ring-1 ring-accent/35"
        : "text-text2 hover:bg-bg3 hover:text-textDefault"
    }`;
  };

  const navItems = [
    { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard, classes: "text-text2 hover:bg-bg3 hover:text-textDefault" },
    { href: "/dashboard/defects", label: "Defect Masterlist", icon: Map, classes: "text-text2 hover:bg-bg3 hover:text-textDefault" },
    { href: "/dashboard/reports", label: "Engineering Reports", icon: FileText, classes: "text-text2 hover:bg-bg3 hover:text-textDefault" },
    { href: "/portal/analytics", label: "Analytics", icon: BarChart2, classes: "text-text2 hover:bg-bg3 hover:text-textDefault" },
    // Any member (except applicants) can submit news/evidence — the manager
    // pages are their queue, so the links are open to all members. Approvers
    // get a count badge for items waiting on them.
    ...(isMemberAuthor(profile?.role) ? [{ href: "/dashboard/news", label: "Newsroom Manager", icon: Megaphone, classes: "text-text2 hover:bg-bg3 hover:text-textDefault", badge: pendingCounts.news }] : []),
    ...(isMemberAuthor(profile?.role) ? [{ href: "/dashboard/evidence", label: "Evidence Gallery", icon: FileText, classes: "text-text2 hover:bg-bg3 hover:text-textDefault", badge: pendingCounts.evidence }] : []),
    ...(canApproveContent(profile?.role) ? [{ href: "/dashboard/approvals", label: "Approvals", icon: ClipboardCheck, classes: "text-text2 hover:bg-bg3 hover:text-textDefault", badge: pendingCounts.news + pendingCounts.evidence + pendingCounts.wiki + pendingCounts.reports }] : []),
    ...(canManageSocialLinks(profile?.role) ? [{ href: "/dashboard/social-links", label: "Social Links", icon: Share2, classes: "text-text2 hover:bg-bg3 hover:text-textDefault" }] : []),
    { href: "/dashboard/directory", label: "Member Directory", icon: Users, classes: "text-text2 hover:bg-bg3 hover:text-textDefault" },
    { href: "/dashboard/contact-messages", label: "Contact Inbox", icon: Mail, classes: "text-text2 hover:bg-bg3 hover:text-textDefault", badge: queueCounts.contactUnread },
    { href: "/dashboard/applications", label: "Applications", icon: ClipboardList, classes: "text-text2 hover:bg-bg3 hover:text-textDefault", badge: canReviewApplications(profile?.role) ? queueCounts.applications : 0 },
    ...(["owner", "admin"].includes(profile?.role || "") ? [{ href: "/dashboard/intake", label: "Intake Cycles", icon: CalendarDays, classes: "text-text2 hover:bg-bg3 hover:text-textDefault" }] : []),
    ...(["owner", "admin"].includes(profile?.role || "") ? [{ href: "/dashboard/zones", label: "Campus Zones", icon: MapPin, classes: "text-text2 hover:bg-bg3 hover:text-textDefault" }] : []),
    ...(["owner", "admin"].includes(profile?.role || "") ? [{ href: "/dashboard/invite", label: "Invite Member", icon: UserPlus, classes: "text-text2 hover:bg-bg3 hover:text-textDefault" }] : []),
    ...(["owner", "admin"].includes(profile?.role || "") ? [{ href: "/dashboard/email-logs", label: "Mail Log", icon: Mail, classes: "text-text2 hover:bg-bg3 hover:text-textDefault", badge: queueCounts.emailFailed }] : []),
    { href: "/dashboard/profile", label: "My Profile", icon: User, classes: "text-text2 hover:bg-bg3 hover:text-textDefault" },
    { href: "/dashboard/wiki", label: "Knowledge Base", icon: BookOpen, classes: "text-text2 hover:bg-bg3 hover:text-textDefault", badge: pendingCounts.wiki },
    { href: "/dashboard/activity", label: "Activity Timeline", icon: Activity, classes: "text-text2 hover:bg-bg3 hover:text-textDefault" },
    { href: "/dashboard/volunteer", label: "Volunteer Hours", icon: Clock, classes: "text-text2 hover:bg-bg3 hover:text-textDefault", badge: isAdminOrOwner(profile?.role) ? queueCounts.volunteerPending : 0 },
  ];

  return (
    <div className="min-h-screen flex flex-col md:h-dvh md:flex-row md:overflow-hidden">
      <OfflineBanner />
      <aside
        className={`hidden flex-col overflow-x-hidden border-r border-borderDark bg-surfaceStrong text-textDefault transition-all duration-200 ease-in-out md:sticky md:top-0 md:flex md:h-dvh md:shrink-0 ${sidebarExpanded ? "w-72" : "w-16"}`}
      >
         <div className={`flex border-b border-borderDark ${sidebarExpanded ? "items-center gap-3 p-6" : "flex-col items-center gap-3 p-4"}`}>
            <span className="relative inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-borderDark bg-bg2 shadow-[0_10px_24px_rgba(0,0,0,0.35)]">
              <Image
                src="/images/logo.png"
                alt="IMAT"
                width={32}
                height={32}
                loading="eager"
                style={{ width: "32px", height: "32px" }}
                className="rounded-xl object-contain"
              />
            </span>
            {sidebarExpanded ? (
              <div className="min-w-0 flex-1">
                <div className="whitespace-nowrap font-bold tracking-tight text-textDefault">IMAT Portal</div>
                <div className="truncate font-mono text-[10px] uppercase tracking-[0.16em] text-text3">{profile?.role.replace("_", " ")}</div>
              </div>
            ) : null}
            <button
              type="button"
              onClick={toggleSidebar}
              aria-label={sidebarPinned ? "Collapse sidebar" : "Expand sidebar"}
              aria-expanded={sidebarPinned}
              title={sidebarPinned ? "Collapse sidebar" : "Expand sidebar"}
              className="btn-ghost btn-sm shrink-0 !px-2"
            >
              {sidebarPinned ? <PanelLeftClose size={18} /> : <PanelLeftOpen size={18} />}
            </button>
         </div>
         <nav
           onScroll={() => setHoveredNav(null)}
           className={`scrollbar-thin min-h-0 flex-grow space-y-2 overflow-y-auto overflow-x-hidden ${sidebarExpanded ? "p-4" : "p-2"}`}
         >
            {navItems.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                aria-current={isActiveNavItem(item.href) ? "page" : undefined}
                {...navTipProps(item.label)}
                className={navItemClassName(item.href, item.classes, sidebarExpanded)}
              >
                <item.icon size={18} className="shrink-0" />
                {sidebarExpanded ? <span className="whitespace-nowrap">{item.label}</span> : null}
                {"badge" in item ? navBadge(item.badge, sidebarExpanded) : null}
              </Link>
            ))}

            {sidebarExpanded ? (
              <div className="px-4 pb-1 pt-2 font-mono text-[10px] uppercase tracking-wider text-text3">Field Operations</div>
            ) : null}

            {['admin', 'owner', 'field_officer', 'technical_officer'].includes(profile?.role || '') && (
              <Link href="/dashboard/defects/new" {...navTipProps("New Assessment")} className={`flex items-center gap-3 rounded-md py-3 text-sm font-bold text-warning transition-colors hover:bg-warning/10 hover:text-warning ${sidebarExpanded ? "px-4" : "justify-center px-2"}`}>
                 <Plus size={18} className="shrink-0" />
                 {sidebarExpanded ? <span className="whitespace-nowrap">New Assessment</span> : null}
               </Link>
            )}

            {isMemberAuthor(profile?.role) && (
               <Link href="/dashboard/campaigns/new" {...navTipProps("Broadcast & Campaigns")} className={`flex items-center gap-3 rounded-md py-3 text-sm font-medium text-text2 transition-colors hover:bg-bg3 hover:text-textDefault ${sidebarExpanded ? "px-4" : "justify-center px-2"}`}>
                 <Megaphone size={18} className="shrink-0" />
                 {sidebarExpanded ? <span className="whitespace-nowrap">Broadcast & Campaigns</span> : null}
               </Link>
            )}

            {sidebarExpanded ? (
              <div className="px-4 pb-1 pt-2 font-mono text-[10px] uppercase tracking-wider text-text3">Public Portal</div>
            ) : null}

            <Link href="/issues" aria-current={isActiveNavItem("/issues") ? "page" : undefined} {...navTipProps("Issue Tracker")} className={portalLinkClassName("/issues", sidebarExpanded)}>
              <Map size={18} className="shrink-0" /> {sidebarExpanded ? <span className="whitespace-nowrap">Issue Tracker</span> : null}
            </Link>
            <Link href="/map" aria-current={isActiveNavItem("/map") ? "page" : undefined} {...navTipProps("Campus Map")} className={portalLinkClassName("/map", sidebarExpanded)}>
              <MapPin size={18} className="shrink-0" /> {sidebarExpanded ? <span className="whitespace-nowrap">Campus Map</span> : null}
            </Link>
            <Link href="/evidence" aria-current={isActiveNavItem("/evidence") ? "page" : undefined} {...navTipProps("Evidence Gallery")} className={portalLinkClassName("/evidence", sidebarExpanded)}>
              <FileText size={18} className="shrink-0" /> {sidebarExpanded ? <span className="whitespace-nowrap">Evidence Gallery</span> : null}
            </Link>
            <Link href="/newsroom" aria-current={isActiveNavItem("/newsroom") ? "page" : undefined} {...navTipProps("Newsroom")} className={portalLinkClassName("/newsroom", sidebarExpanded)}>
              <Megaphone size={18} className="shrink-0" /> {sidebarExpanded ? <span className="whitespace-nowrap">Newsroom</span> : null}
            </Link>

         </nav>
         <div className="border-t border-borderDark bg-bg2 p-4 text-sm text-text3">
            <button onClick={handleLogout} {...navTipProps("Sign Out")} className={`flex w-full items-center gap-3 rounded-md py-3 text-left font-medium transition-colors hover:bg-danger/10 hover:text-danger ${sidebarExpanded ? "px-4" : "justify-center px-2"}`}>
              <LogOut size={18} className="shrink-0" /> {sidebarExpanded ? <span className="whitespace-nowrap">Sign Out</span> : null}
            </button>
         </div>
      </aside>

      <main ref={mainRef} className="flex-grow flex flex-col min-h-screen md:h-dvh md:min-h-0 md:overflow-y-auto">
        <header className="sticky top-0 z-10 flex h-16 items-center justify-between gap-2 border-b border-borderDark bg-surfaceStrong px-4 backdrop-blur-md sm:px-6 md:px-8">
            <div className="flex items-center gap-3 min-w-0">
              <button
                onClick={() => setMenuOpen((current) => !current)}
                className="btn-ghost btn-sm !px-2 md:hidden"
                aria-label="Toggle dashboard menu"
              >
                {menuOpen ? <X size={18} /> : <Menu size={18} />}
              </button>
              <h1 className="truncate font-mono text-xs text-text3 sm:text-sm"><span className="hidden sm:inline">Operations console / </span><strong className="text-textDefault">{profile?.full_name}</strong></h1>
            </div>
            <div className="flex items-center gap-3">
              <NotificationBell />
              <ThemeToggle compact />
              <Link href="/dashboard/profile" className="hidden sm:flex h-9 w-9 items-center justify-center rounded-full border border-soft overflow-hidden bg-primary/10 text-sm font-bold text-textDefault">
                {profile?.avatar_url ? (
                  <Image
                    src={profile.avatar_url && profile.avatar_url.includes('res.cloudinary.com') ? optimizeCloudinaryUrl(profile.avatar_url) : profile.avatar_url}
                    alt={profile?.full_name || "Profile"}
                    width={36}
                    height={36}
                    unoptimized
                    className="h-full w-full object-cover"
                  />
                ) : (
                  initials
                )}
              </Link>
              <Link href="/" className="btn btn-outline btn-sm"><Home size={16} /> Home</Link>
            </div>
        </header>
        <AnimatePresence>
          {menuOpen && (
            <>
              <motion.div
                className="fixed inset-0 z-20 bg-slate-950/50 md:hidden"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                onClick={() => setMenuOpen(false)}
              />
              <motion.aside
                className="scrollbar-thin fixed left-0 top-16 z-30 h-[calc(100dvh-4rem)] w-80 max-w-[88vw] overflow-y-auto overscroll-contain border-r border-borderDark bg-surfaceStrong p-4 pb-24 text-textDefault shadow-2xl md:hidden"
                style={{ WebkitOverflowScrolling: "touch" }}
                initial={{ x: -24, opacity: 0 }}
                animate={{ x: 0, opacity: 1 }}
                exit={{ x: -24, opacity: 0 }}
              >
                <nav className="space-y-2">
                  {navItems.map((item) => (
                    <Link
                      key={item.href}
                      href={item.href}
                      onClick={() => setMenuOpen(false)}
                      aria-current={isActiveNavItem(item.href) ? "page" : undefined}
                      className={navItemClassName(item.href, item.classes, true)}
                    >
                      <item.icon size={18} /> {item.label}
                      {"badge" in item ? navBadge(item.badge, true) : null}
                    </Link>
                  ))}
                  {['admin', 'owner', 'field_officer', 'technical_officer'].includes(profile?.role || '') && (
                    <Link href="/dashboard/defects/new" onClick={() => setMenuOpen(false)} className="flex items-center gap-3 rounded-md px-4 py-3 text-sm font-bold text-warning transition-colors hover:bg-warning/10 hover:text-warning">
                      + New Assessment
                    </Link>
                  )}
                  {isMemberAuthor(profile?.role) && (
                    <Link href="/dashboard/campaigns/new" onClick={() => setMenuOpen(false)} className="flex items-center gap-3 rounded-md px-4 py-3 text-sm font-medium text-text2 transition-colors hover:bg-bg3 hover:text-textDefault">
                      <Megaphone size={18} /> Broadcast & Campaigns
                    </Link>
                  )}
                  <div className="px-4 pb-1 pt-2 font-mono text-[10px] uppercase tracking-wider text-text3">Public Portal</div>
                  <Link href="/issues" onClick={() => setMenuOpen(false)} aria-current={isActiveNavItem("/issues") ? "page" : undefined} className={portalLinkClassName("/issues", true)}>
                    <Map size={18} /> Issue Tracker
                  </Link>
                  <Link href="/map" onClick={() => setMenuOpen(false)} aria-current={isActiveNavItem("/map") ? "page" : undefined} className={portalLinkClassName("/map", true)}>
                    <MapPin size={18} /> Campus Map
                  </Link>
                  <Link href="/evidence" onClick={() => setMenuOpen(false)} aria-current={isActiveNavItem("/evidence") ? "page" : undefined} className={portalLinkClassName("/evidence", true)}>
                    <FileText size={18} /> Evidence Gallery
                  </Link>
                  <Link href="/newsroom" onClick={() => setMenuOpen(false)} aria-current={isActiveNavItem("/newsroom") ? "page" : undefined} className={portalLinkClassName("/newsroom", true)}>
                    <Megaphone size={18} /> Newsroom
                  </Link>
                  <button onClick={handleLogout} className="flex w-full items-center gap-3 rounded-md px-4 py-3 text-left text-sm font-medium text-text2 transition-colors hover:bg-danger/10 hover:text-danger">
                    <LogOut size={18} /> Sign Out
                  </button>
                </nav>
              </motion.aside>
            </>
          )}
        </AnimatePresence>
        <div className="flex-grow p-4 md:p-8">
          {children}
        </div>
      </main>
      {hoveredNav ? (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed left-[72px] z-50 -translate-y-1/2 whitespace-nowrap rounded-md border border-borderDark bg-surfaceStrong px-3 py-2 text-sm font-bold text-textDefault shadow-xl"
          style={{ top: hoveredNav.centreY }}
        >
          {hoveredNav.label}
        </div>
      ) : null}
    </div>
  );
}
