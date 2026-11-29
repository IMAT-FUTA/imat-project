import type { Metadata } from "next";
import Link from "next/link";
import { BarChart3, ClipboardList, MapPin, Megaphone, Newspaper } from "lucide-react";
import { Breadcrumbs } from "@/components/layout/Breadcrumbs";
import { buildPageMetadata } from "@/lib/seo";
import { createSupabaseClient } from "@/lib/supabase/server";

// The portal landing used to be login-gated; it only links to public
// views and public counts, so it is public now (see the proxy carve-out).
export const metadata: Metadata = buildPageMetadata({
  title: "Portal · IMAT FUTA",
  description: "The IMAT FUTA portal — the public issue tracker, campus map, evidence board, newsroom and campus analytics in one place.",
  path: "/portal",
});

const CARDS = [
  {
    href: "/issues",
    icon: ClipboardList,
    title: "Issue Tracker",
    description: "Every reported defect on campus, its status, and its history — plus a box to track your own report.",
  },
  {
    href: "/map",
    icon: MapPin,
    title: "Campus Map",
    description: "Defects pinned on the FUTA campus, coloured by status, with directions to each one.",
  },
  {
    href: "/evidence",
    icon: Newspaper,
    title: "Evidence Board",
    description: "Before-and-after photos of repairs — the proof that a report turned into a fix.",
  },
  {
    href: "/newsroom",
    icon: Megaphone,
    title: "Newsroom",
    description: "Broadcasts and announcements from the team, with alerts you can turn on.",
  },
  {
    href: "/portal/analytics",
    icon: BarChart3,
    title: "Analytics",
    description: "Defect trends by zone, category and severity, resolution times, and member activity across campus.",
  },
];

// Live counts are fetched in a plain helper (not the component body)
// so the impure Date.now() call stays out of the render.
async function loadPortalCounts(): Promise<{ total: number | null; resolvedThisWeek: number | null }> {
  try {
    const supabase = await createSupabaseClient();
    const weekAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
    const [{ count: total }, { count: resolved }] = await Promise.all([
      supabase.from("defects").select("id", { count: "exact", head: true }),
      supabase
        .from("defects")
        .select("id", { count: "exact", head: true })
        .eq("status", "resolved")
        .gte("resolved_at", weekAgo),
    ]);
    return { total, resolvedThisWeek: resolved };
  } catch {
    return { total: null, resolvedThisWeek: null };
  }
}

// /portal used to redirect straight to /portal/analytics, so the portal
// itself had no landing page. It now lists its sections.
export default async function PortalPage() {
  // Live counts are public stats (same numbers the tracker shows). Any
  // failure hides the strip instead of breaking the page.
  const { total: totalDefects, resolvedThisWeek } = await loadPortalCounts();

  return (
    <div className="mx-auto max-w-5xl animate-in fade-in duration-500 px-4 pb-16 pt-6 sm:px-6">
      <Breadcrumbs className="mb-8" />

      <div className="mb-8">
        <div className="mb-4 inline-flex items-center gap-2 rounded-full border border-primary/20 bg-primary/10 px-3 py-1 text-xs font-mono uppercase tracking-wider text-primary">
          <BarChart3 size={14} /> Portal
        </div>
        <h1 className="mb-2 text-2xl font-bold text-textDefault md:text-3xl">IMAT portal</h1>
        <p className="max-w-2xl text-text2">
          Everything public about campus infrastructure in one place — the tracker, the map, the proof of
          repairs, the news, and the numbers.
        </p>
      </div>

      {totalDefects !== null && (
        <div className="mb-8 flex flex-wrap gap-3" aria-label="Live campus counts">
          <span className="rounded-xl border border-borderDark bg-surface px-4 py-3 text-sm">
            <span className="font-black text-textDefault">{totalDefects}</span>{" "}
            <span className="text-text2">defects reported</span>
          </span>
          {resolvedThisWeek !== null && (
            <span className="rounded-xl border border-borderDark bg-surface px-4 py-3 text-sm">
              <span className="font-black text-textDefault">{resolvedThisWeek}</span>{" "}
              <span className="text-text2">resolved this week</span>
            </span>
          )}
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        {CARDS.map(({ href, icon: Icon, title, description }) => (
          <Link
            key={href}
            href={href}
            className="group rounded-xl border border-soft bg-bg2 p-6 transition-colors hover:border-primary"
          >
            <span className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-primary/30 bg-primary/10 text-primary">
              <Icon size={18} />
            </span>
            <h2 className="mt-4 text-lg font-bold text-textDefault group-hover:text-primary transition-colors">
              {title}
            </h2>
            <p className="mt-1 text-sm text-text2">{description}</p>
            <span className="mt-4 block text-sm font-semibold text-primary">Open →</span>
          </Link>
        ))}
      </div>

      <Link href="/dashboard" className="mt-8 inline-block text-sm font-semibold text-primary hover:underline">
        ← Back to the dashboard
      </Link>
    </div>
  );
}
