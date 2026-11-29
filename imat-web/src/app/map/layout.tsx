import type { Metadata } from "next";
import { buildPageMetadata } from "@/lib/seo";
import DashboardShell from "@/components/dashboard/DashboardShell";

export const metadata: Metadata = buildPageMetadata({
  title: "Campus Map · IMAT FUTA",
  description:
    "Reported infrastructure issues pinned on the FUTA campus map, coloured by status. Tap a pin for the issue and a link to its full record.",
  path: "/map",
});

export default function MapLayout({ children }: { children: React.ReactNode }) {
  // Signed-in members see the dashboard sidebar here; visitors see the
  // public page unchanged.
  return <DashboardShell requireAuth={false}>{children}</DashboardShell>;
}
