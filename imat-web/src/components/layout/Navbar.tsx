"use client";

import Link from "next/link";
import { AlertTriangle, ArrowUpRight, ChevronDown, Gauge, Menu, Search, X } from "lucide-react";
import { useState, useEffect, useRef } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { usePathname } from "next/navigation";

import Image from "next/image";
import ThemeToggle from "@/components/ThemeToggle";
import { createSupabaseClient } from "@/lib/supabase/client";

export function Navbar() {
  const [isOpen, setIsOpen] = useState(false);
  const [isMoreOpen, setIsMoreOpen] = useState(false);
  const [isLoggedIn, setIsLoggedIn] = useState(false);
  const moreMenuRef = useRef<HTMLDivElement | null>(null);
  const pathname = usePathname();

  const navLink = (href: string) =>
    `shrink-0 whitespace-nowrap rounded-md px-1.5 py-2 text-xs font-bold uppercase tracking-[0.1em] transition-all ${
      pathname === href ? "bg-bg3 text-textDefault" : "text-text2 hover:bg-bg3 hover:text-textDefault"
    }`;

  const mobileNavLink = (href: string) =>
    `block rounded-md border px-4 py-3 transition-colors ${
      pathname === href
        ? "border-primary/60 bg-primary/10 font-bold text-primary"
        : "border-borderDark bg-bg text-textDefault hover:border-primary/60 hover:text-primary"
    }`;

  useEffect(() => {
    setIsOpen(false);
    setIsMoreOpen(false);
  }, [pathname]);

  // Never leave the mobile overlay stuck open at desktop widths: if
  // the menu was opened below lg and the viewport is widened (or the
  // window was resized), close it as soon as lg hits. The reverse
  // also holds: the desktop "More" dropdown only exists at lg+, so
  // close it when the viewport drops below lg.
  useEffect(() => {
    if (typeof window === "undefined") return;
    const mq = window.matchMedia("(min-width: 1024px)");
    const onViewportChange = () => {
      if (mq.matches) setIsOpen(false);
      else setIsMoreOpen(false);
    };
    mq.addEventListener("change", onViewportChange);
    return () => mq.removeEventListener("change", onViewportChange);
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;
    document.body.style.overflow = isOpen ? "hidden" : "";
    return () => {
      document.body.style.overflow = "";
    };
  }, [isOpen]);

  // The desktop "More" menu is a compact dropdown, not a full-screen
  // overlay: it closes on outside click, Escape, or navigation.
  useEffect(() => {
    if (!isMoreOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (moreMenuRef.current && !moreMenuRef.current.contains(e.target as Node)) {
        setIsMoreOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setIsMoreOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [isMoreOpen]);

  useEffect(() => {
    const supabase = createSupabaseClient();
    const checkAuth = async () => {
      const { data } = await supabase.auth.getSession();
      setIsLoggedIn(Boolean(data.session));
    };
    checkAuth();
    // Stay in step with sign-in/sign-out without a full page reload
    // (e.g. after signing out from the dashboard shell, the public
    // navbar must stop offering member actions).
    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      setIsLoggedIn(Boolean(session));
    });
    return () => {
      listener.subscription.unsubscribe();
    };
  }, []);

  // Signed-in members are not strangers: the navbar offers "My
  // dashboard" instead of "Apply to Join".
  const applyAction = isLoggedIn ? (
    <Link href="/dashboard" className="btn-primary btn-sm">
      <Gauge size={15} />
      My dashboard
    </Link>
  ) : (
    <Link href="/apply" className="btn-outline btn-sm">
      Apply to Join
      <ArrowUpRight size={15} />
    </Link>
  );

  return (
    <>
    <nav className="sticky top-0 z-50 border-b border-borderDark bg-surfaceStrong/95 backdrop-blur-xl">
      {/* The bar is grid auto/1fr/auto inside a 1600px container: the
          links are all shrink-0 nowrap, so the middle track must never
          be narrower than their total width or the centred row spills
          over the logo on the left and the actions on the right (HOME
          over the "Infrastructure Ops" subtitle, ABOUT clipped by the
          search icon). So the desktop row appears at lg with the five
          priority links inline; Members/About/FAQ/Campus Analytics
          live in the compact "More" dropdown below it — the page stays
          visible behind it, it never covers the full screen. "Apply to
          Join" waits for xl, and the container is wider than the
          page's 7xl so the row fits at lg+. */}
      <div className="mx-auto grid h-[4.5rem] max-w-[1600px] grid-cols-[auto_1fr_auto] items-center gap-2 px-4 sm:px-6">
        <div className="flex min-w-0 items-center">
          <Link href="/" className="group flex min-w-0 items-center gap-3 font-mono text-xl font-bold tracking-tight text-textDefault">
              <span className="relative inline-flex h-11 w-11 items-center justify-center rounded-lg border border-borderDark bg-bg2">
                <Image
                  src="/images/logo.png"
                  alt="IMAT Logo"
                  width={36}
                  height={36}
                  loading="eager"
                  style={{ width: "36px", height: "36px" }}
                  priority
                  className="shrink-0 rounded-xl object-contain"
                />
              </span>
              <span className="hidden min-w-0 sm:block">
                <span className="block text-sm leading-none tracking-[0.18em]">IMAT</span>
                <span className="mt-1 hidden text-[10px] font-semibold uppercase tracking-[0.22em] text-text3 xl:block">Infrastructure Ops</span>
              </span>
            </Link>
        </div>

        <div className="hidden min-w-0 items-center justify-center gap-1 lg:flex">
          <Link href="/" className={navLink("/")}>Home</Link>
          <Link href="/issues" className={navLink("/issues")}>Tracker</Link>
          <Link href="/map" className={navLink("/map")}>Campus Map</Link>
          <Link href="/evidence" className={navLink("/evidence")}>Evidence</Link>
          <Link href="/newsroom" className={navLink("/newsroom")}>Newsroom</Link>

          {/* Desktop "More" menu: a compact dropdown panel under the
              header, right-aligned and auto-width — the page stays
              visible behind it. No backdrop, no full-screen panel. */}
          <div ref={moreMenuRef} className="relative shrink-0">
            <button
              type="button"
              onClick={() => setIsMoreOpen((v) => !v)}
              className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md px-1.5 py-2 text-xs font-bold uppercase tracking-[0.1em] text-text2 transition-all hover:bg-bg3 hover:text-textDefault"
              aria-haspopup="true"
              aria-expanded={isMoreOpen}
            >
              More
              <ChevronDown size={14} className={`transition-transform ${isMoreOpen ? "rotate-180" : ""}`} />
            </button>
            {isMoreOpen && (
              <div className="absolute right-0 top-full z-50 mt-2 w-72 rounded-lg border border-borderDark bg-bg p-2 shadow-lg">
                <Link href="/members" onClick={() => setIsMoreOpen(false)} className={`${navLink("/members")} block w-full text-left`}>Members</Link>
                <Link href="/about" onClick={() => setIsMoreOpen(false)} className={`${navLink("/about")} block w-full text-left`}>About</Link>
                <Link href="/faq" onClick={() => setIsMoreOpen(false)} className={`${navLink("/faq")} block w-full text-left`}>FAQ</Link>
                <Link href="/portal/analytics" onClick={() => setIsMoreOpen(false)} className={`${navLink("/portal/analytics")} block w-full text-left`}>Campus Analytics</Link>
                <div className="my-2 border-t border-borderDark" />
                {isLoggedIn ? (
                  <Link href="/dashboard" onClick={() => setIsMoreOpen(false)} className="btn-primary w-full py-2.5">
                    <Gauge size={15} />
                    My dashboard
                  </Link>
                ) : (
                  <>
                    <Link href="/login" onClick={() => setIsMoreOpen(false)} className="btn-outline w-full py-2.5">
                      Member Login
                    </Link>
                    <Link href="/apply" onClick={() => setIsMoreOpen(false)} className="btn-outline mt-2 w-full py-2.5">
                      Apply to Join
                      <ArrowUpRight size={15} />
                    </Link>
                  </>
                )}
              </div>
            )}
          </div>
        </div>

        <div className="hidden items-center justify-end gap-2 lg:flex">
          <Link
            href="/search"
            className="rounded-md border border-borderDark bg-surface px-2 py-2 text-textDefault transition-colors hover:bg-bg3"
            aria-label="Search the site"
          >
            <Search size={18} />
          </Link>
          <ThemeToggle compact />

          {isLoggedIn ? null : (
            <Link href="/login" className="btn-ghost btn-sm">
              Login
            </Link>
          )}

          <Link href="/report" className="btn-accent btn-sm">
            <AlertTriangle size={15} />
            Report Issue
          </Link>

          <span className="hidden xl:inline-flex">{applyAction}</span>
        </div>

        <div className="flex items-center justify-end gap-2 lg:hidden">
          <Link
            href="/search"
            className="rounded-md border border-borderDark bg-surface px-2 py-2 text-textDefault transition-colors hover:bg-bg3"
            aria-label="Search the site"
          >
            <Search size={18} />
          </Link>
          <ThemeToggle compact />

          <button
            onClick={() => setIsOpen(!isOpen)}
            className="rounded-md border border-borderDark bg-surface px-2 py-2 text-textDefault transition-colors hover:bg-bg3"
            aria-expanded={isOpen}
            aria-label="Toggle mobile menu"
          >
            {isOpen ? <X size={22} /> : <Menu size={22} />}
          </button>
        </div>
      </div>
    </nav>

      {/* The mobile menu lives outside the sticky nav: the nav's
          backdrop-blur creates a containing block, so a fixed overlay
          rendered inside it would only cover the header strip instead
          of the whole page. The panel is a solid background so page
          text can never bleed through it. */}
      <AnimatePresence>
        {isOpen && (
          <>
             <motion.div
              className="fixed inset-0 z-40 bg-black/80 lg:hidden"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setIsOpen(false)}
            />

            <motion.div
              className="fixed inset-x-0 top-[4.5rem] z-50 px-3 lg:hidden"
              initial={{ opacity: 0, y: -14 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -14 }}
              transition={{ duration: 0.2, ease: "easeOut" }}
            >
              <div className="max-h-[calc(100vh-5.25rem)] overflow-y-auto rounded-lg border border-borderDark bg-bg p-4 shadow-lg">

                <div className="grid grid-cols-1 gap-2 text-sm font-semibold">
                  <Link href="/" className={mobileNavLink("/")}>Home</Link>
                  <Link href="/issues" className={mobileNavLink("/issues")}>Issue Tracker</Link>
                  <Link href="/map" className={mobileNavLink("/map")}>Campus Map</Link>
                  <Link href="/evidence" className={mobileNavLink("/evidence")}>Evidence Gallery</Link>
                  <Link href="/newsroom" className={mobileNavLink("/newsroom")}>Newsroom</Link>
                  <Link href="/members" className={mobileNavLink("/members")}>Members</Link>
                  <Link href="/about" className={mobileNavLink("/about")}>About</Link>
                  <Link href="/faq" className={mobileNavLink("/faq")}>FAQ</Link>
                  <Link href="/portal/analytics" className={mobileNavLink("/portal/analytics")}>Campus Analytics</Link>
                </div>

                <div className="mt-4 grid grid-cols-1 gap-2">
                  {isLoggedIn ? (
                    <Link href="/dashboard" className="btn-primary w-full py-3">
                      My dashboard
                    </Link>
                  ) : (
                    <Link href="/login" className="btn-outline w-full py-3">
                      Member Login
                    </Link>
                  )}

                  <Link href="/report" className="btn-accent w-full py-3">
                    Report Issue
                  </Link>

                  {isLoggedIn ? null : (
                    <Link href="/apply" className="btn-outline w-full py-3">
                      Apply to Join
                    </Link>
                  )}
                </div>
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>
    </>
  );
}
