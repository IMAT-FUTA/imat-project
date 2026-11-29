import type { Metadata } from "next";
import Link from "next/link";
import { BarChart3 } from "lucide-react";
import { Breadcrumbs } from "@/components/layout/Breadcrumbs";

// The portal landing is login-gated (proxy redirects visitors to /login),
// so it is not indexed — only its public section, /portal/analytics, is.
export const metadata: Metadata = {
  title: "Member Portal · IMAT FUTA",
  description: "The IMAT FUTA member portal — analytics, tracker and tools for members.",
  robots: { index: false, follow: false },
};

// /portal used to redirect straight to /portal/analytics, so the portal
// itself had no landing page. It now lists its sections.
export default function PortalPage() {
  return (
    <div className="mx-auto max-w-5xl animate-in fade-in duration-500 px-4 pb-16 pt-6 sm:px-6">
      <Breadcrumbs className="mb-8" />

      <div className="mb-8">
        <div className="mb-4 inline-flex items-center gap-2 rounded-full border border-primary/20 bg-primary/10 px-3 py-1 text-xs font-mono uppercase tracking-wider text-primary">
          <BarChart3 size={14} /> Member Portal
        </div>
        <h1 className="mb-2 text-2xl font-bold text-textDefault md:text-3xl">Member portal</h1>
        <p className="max-w-2xl text-text2">
          The portal gathers IMAT&apos;s public-facing views in one place — starting with the analytics dashboard.
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Link
          href="/portal/analytics"
          className="group rounded-xl border border-soft bg-bg2 p-6 transition-colors hover:border-primary"
        >
          <span className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-primary/30 bg-primary/10 text-primary">
            <BarChart3 size={18} />
          </span>
          <h2 className="mt-4 text-lg font-bold text-textDefault group-hover:text-primary transition-colors">
            Analytics
          </h2>
          <p className="mt-1 text-sm text-text2">
            Defect trends by zone, category and severity, resolution times, and member activity across campus.
          </p>
          <span className="mt-4 block text-sm font-semibold text-primary">
            Open analytics →
          </span>
        </Link>
      </div>

      <Link href="/dashboard" className="mt-8 inline-block text-sm font-semibold text-primary hover:underline">
        ← Back to the dashboard
      </Link>
    </div>
  );
}
