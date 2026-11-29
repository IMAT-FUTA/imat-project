import type { Metadata } from "next";
import { buildPageMetadata } from "@/lib/seo";
import DashboardShell from "@/components/dashboard/DashboardShell";

export const metadata: Metadata = buildPageMetadata({
  title: "Public Issue Tracker · IMAT FUTA",
  description:
    "Live tracking of all reported infrastructural issues on the FUTA campus. Internal severity metrics and officer assignments are hidden to protect student privacy and field operations.",
  path: "/issues",
});

export default function IssuesLayout({ children }: { children: React.ReactNode }) {
  // Signed-in members see the dashboard sidebar here (including on an
  // issue detail page); visitors see the public page unchanged.
  return <DashboardShell requireAuth={false}>{children}</DashboardShell>;
}
