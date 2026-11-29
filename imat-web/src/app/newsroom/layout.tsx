import DashboardShell from "@/components/dashboard/DashboardShell";

export default function NewsroomLayout({ children }: { children: React.ReactNode }) {
  // Signed-in members see the dashboard sidebar here (including on an
  // article page); visitors see the public page unchanged.
  return <DashboardShell requireAuth={false}>{children}</DashboardShell>;
}
