import {
  ClipboardList,
  Crown,
  FileText,
  GraduationCap,
  HardHat,
  MapPin,
  Megaphone,
  Shield,
  ShieldAlert,
  ShieldCheck,
  User,
  Users,
  Wallet,
  Wrench,
  type LucideIcon,
} from "lucide-react";
import { toRoleLabel } from "@/lib/roleHierarchy";

/**
 * Shared role badge — one distinct look per member role, used wherever a
 * member's role is shown (public member rows, directory, profile).
 * Tones use the theme tokens only, so badges read on light and dark.
 */
const ROLE_META: Record<string, { tone: string; Icon: LucideIcon }> = {
  owner: { tone: "bg-danger/10 text-danger border-danger/20", Icon: Shield },
  admin: { tone: "bg-warning/10 text-warning border-warning/20", Icon: ShieldCheck },
  faculty_advisor: { tone: "bg-success/10 text-success border-success/20", Icon: GraduationCap },
  president: { tone: "bg-primary/10 text-primary border-primary/20", Icon: Crown },
  vice_president: { tone: "bg-primary/10 text-primary border-primary/20", Icon: Users },
  technical_officer: { tone: "bg-success/10 text-success border-success/20", Icon: Wrench },
  documentation_officer: { tone: "bg-primary/10 text-primary border-primary/20", Icon: FileText },
  field_officer: { tone: "bg-warning/10 text-warning border-warning/20", Icon: MapPin },
  advocacy_officer: { tone: "bg-success/10 text-success border-success/20", Icon: Megaphone },
  works_dept: { tone: "bg-danger/10 text-danger border-danger/20", Icon: HardHat },
  secretary: { tone: "bg-primary/10 text-primary border-primary/20", Icon: ClipboardList },
  financial_secretary: { tone: "bg-warning/10 text-warning border-warning/20", Icon: Wallet },
  hse_officer: { tone: "bg-danger/10 text-danger border-danger/20", Icon: ShieldAlert },
  member: { tone: "bg-bg3 text-text2 border-soft", Icon: User },
  applicant: { tone: "bg-bg3 text-text2 border-soft", Icon: User },
};

export default function RoleBadge({
  role,
  className = "",
}: {
  role: string | null | undefined;
  className?: string;
}) {
  const meta = ROLE_META[role ?? ""] ?? { tone: "bg-bg3 text-text2 border-soft", Icon: User };
  const Icon = meta.Icon;
  return (
    <span
      className={`inline-flex max-w-full items-center gap-1 rounded border px-2.5 py-1 text-xs font-bold uppercase tracking-wider ${meta.tone} ${className}`}
    >
      <Icon size={10} className="shrink-0" />
      <span className="truncate">{toRoleLabel(role)}</span>
    </span>
  );
}
