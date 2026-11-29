"use client";

import { usePathname } from "next/navigation";
import { motion, useReducedMotion } from "framer-motion";
import type { Transition } from "framer-motion";
import { Navbar } from "@/components/layout/Navbar";
import { Footer } from "@/components/layout/Footer";
import { SkipLink } from "@/components/layout/SkipLink";
import BrowserNewsNotifier from "@/components/notifications/BrowserNewsNotifier";
import { NavigationTracker } from "@/components/layout/NavigationTracker";
import { Chatbot } from "@/components/chatbot/Chatbot";

// Sidebar-linked public pages: they live outside /dashboard, but a signed-in
// member sees them inside the dashboard shell (DashboardShell), so the
// public navbar/footer must stay out of the way — exactly like /dashboard.
// That decision belongs to DashboardShell alone: it checks the REAL session,
// while this shell only sees a cookie snapshot. When the two disagreed
// (stale/expired auth cookie, no valid session) a visitor got neither the
// sidebar NOR the public top bar — just the page and its lone "Home"
// breadcrumb. So SiteShell never renders chrome on portal routes at all;
// DashboardShell renders the sidebar for members and the public top bar
// (Navbar + Footer) for visitors, from the same session check.
const PORTAL_ROUTES = ["/portal/analytics", "/issues", "/map", "/evidence", "/newsroom"];

function isPortalRoute(pathname: string) {
  return PORTAL_ROUTES.some((route) => pathname === route || pathname.startsWith(`${route}/`));
}

export function SiteShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const isDashboardRoute = pathname.startsWith("/dashboard");
  const hideChrome = isDashboardRoute || isPortalRoute(pathname);
  const prefersReducedMotion = useReducedMotion();
  const easingCurve = [0.22, 1, 0.36, 1] as const;

  const mainInitial = prefersReducedMotion ? { opacity: 1, y: 0 } : { opacity: 0, y: 12 };
  const mainAnimate = { opacity: 1, y: 0 };
  const mainTransition: Transition = prefersReducedMotion
    ? { duration: 0 }
    : { duration: 0.45, ease: easingCurve };

  return (
    <>
      <BrowserNewsNotifier />
      <NavigationTracker />
      <SkipLink />
      {!hideChrome && <Navbar />}
      <motion.main
        key={pathname}
        id="main-content"
        className="relative flex-grow"
        initial={mainInitial}
        animate={mainAnimate}
        transition={mainTransition}
      >
        {children}
      </motion.main>
      {!hideChrome && <Footer />}
      {/* Help chatbot: mounted here (not inside the page main) so it survives
          client navigation and shows on public pages, portal routes and the
          dashboard alike. */}
      <Chatbot />
    </>
  );
}
