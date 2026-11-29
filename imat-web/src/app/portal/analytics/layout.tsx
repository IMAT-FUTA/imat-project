import DashboardShell from "@/components/dashboard/DashboardShell";

export default function AnalyticsLayout({ children }: { children: React.ReactNode }) {
  // Signed-in members see the dashboard sidebar here; the route stays
  // login-gated for visitors via the proxy, exactly as before.
  return <DashboardShell requireAuth={false}>{children}</DashboardShell>;
}
