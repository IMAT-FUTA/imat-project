import type { Metadata } from "next";
import DashboardShell from "@/components/dashboard/DashboardShell";
import { buildPageMetadata } from "@/lib/seo";

export const metadata: Metadata = buildPageMetadata({
  title: "Campus Analytics · IMAT FUTA",
  description:
    "Defect trends by zone, category and severity, resolution times and member activity across the FUTA campus — public, no sign-in needed.",
  path: "/portal/analytics",
});

export default function AnalyticsLayout({ children }: { children: React.ReactNode }) {
  // Signed-in members see the dashboard sidebar here; signed-out visitors
  // see the same page with the public navbar instead — the route is
  // public since the analytics-public batch (proxy carves it out).
  return <DashboardShell requireAuth={false}>{children}</DashboardShell>;
}
