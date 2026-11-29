"use client";

import { useSyncExternalStore } from "react";
import { usePathname } from "next/navigation";
import { motion, useReducedMotion } from "framer-motion";
import type { Transition } from "framer-motion";
import { Navbar } from "@/components/layout/Navbar";
import { Footer } from "@/components/layout/Footer";
import BrowserNewsNotifier from "@/components/notifications/BrowserNewsNotifier";
import { hasSupabaseAuthCookie, subscribeToAuthCookieChange } from "@/lib/supabase/authCookie";

// Sidebar-linked public pages: they live outside /dashboard, but a signed-in
// member sees them inside the dashboard shell (DashboardShell), so the
// public navbar/footer must stay out of the way — exactly like /dashboard.
// Signed-out visitors see the public chrome as before.
const PORTAL_ROUTES = ["/portal/analytics", "/issues", "/map", "/evidence", "/newsroom"];

function isPortalRoute(pathname: string) {
  return PORTAL_ROUTES.some((route) => pathname === route || pathname.startsWith(`${route}/`));
}

export function SiteShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const isDashboardRoute = pathname.startsWith("/dashboard");
  // Cookie snapshot first (correct on first paint in the common case),
  // then the live auth subscription keeps it right across sign-in/out.
  // Server snapshot is false: visitors always get the public chrome.
  const signedIn = useSyncExternalStore(subscribeToAuthCookieChange, hasSupabaseAuthCookie, () => false);
  const hideChrome = isDashboardRoute || (isPortalRoute(pathname) && signedIn);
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
      {!hideChrome && <Navbar />}
      <motion.main
        key={pathname}
        className="relative flex-grow"
        initial={mainInitial}
        animate={mainAnimate}
        transition={mainTransition}
      >
        {children}
      </motion.main>
      {!hideChrome && <Footer />}
    </>
  );
}
