import DashboardShell from "@/components/dashboard/DashboardShell";

export default function AnalyticsLayout({ children }: { children: React.ReactNode }) {
  // Signed-in members see the dashboard sidebar here; signed-out visitors
  // see the same page with the public navbar instead — the route is
  // public since the analytics-public batch (proxy carves it out).
  return <DashboardShell requireAuth={false}>{children}</DashboardShell>;
}
