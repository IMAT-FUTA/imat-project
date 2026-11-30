import { AlertCircle, ArrowUpCircle, CheckCircle, Clock, type LucideIcon } from "lucide-react";

/**
 * The cached public defects feed (GET /api/public/defects): one response
 * with the defect rows, visible comment counts, zones and total that the
 * tracker and map used to fetch straight from Supabase on every load.
 * Every write path that changes what the feed serves revalidates this
 * path on demand (report creation, dashboard lifecycle actions,
 * comment create/hide/delete), so its 30s max-age is only a fallback
 * bound, never the normal delay.
 */
export const PUBLIC_DEFECTS_FEED_PATH = "/api/public/defects";

/**
 * Shared public-facing defect helpers. The public site shows plain stage
 * names — escalated is its own status ("Escalated"), not folded into
 * "Under Assessment" — and acknowledged_by_works reads as "Works Notified".
 */
/** Internal status labels, shared by the masterlist and the detail page. */
export const STATUS_LABEL: Record<string, string> = {
  reported: "Reported",
  assessed: "Assessed",
  escalated: "Escalated",
  acknowledged_by_works: "Works Notified",
  resolved: "Resolved",
};

export function publicStatusGroup(status: string): string {
  if (status === "assessed") return "under_assessment";
  return status;
}

export function publicStatusMeta(status: string): {
  label: string;
  className: string;
  Icon: LucideIcon;
} {
  switch (status) {
    case "reported":
      return { label: "Reported", className: "border-danger/30 bg-danger/10 text-danger", Icon: Clock };
    case "assessed":
      return { label: "Under Assessment", className: "border-warning/35 bg-warning/10 text-warning", Icon: AlertCircle };
    case "escalated":
      // Purple, not red: Reported is already red, and the map pins use
      // purple (#7c3aed) for Escalated — badges and pins agree.
      return { label: "Escalated", className: "border-violet-600/35 bg-violet-600/10 text-violet-700 dark:text-violet-300", Icon: ArrowUpCircle };
    case "acknowledged_by_works":
      return { label: "Works Notified", className: "border-primary/35 bg-primary/10 text-primary", Icon: AlertCircle };
    case "resolved":
      return { label: "Resolved", className: "border-success/35 bg-success/10 text-success", Icon: CheckCircle };
    default:
      return { label: status, className: "border-borderDark bg-bg3 text-text2", Icon: Clock };
  }
}

export const BOARD_CHIPS = ["All", "Drainage", "Roads", "Walkways", "Structures"] as const;
export type BoardChip = (typeof BOARD_CHIPS)[number];

/**
 * Map a stored category value onto a board chip. Defect categories are
 * stored lowercase singular ("drainage", "road", "walkway", "structure",
 * "other"); evidence categories are stored in chip form ("Drainage",
 * "Roads", ...). Anything unmapped (e.g. "other") belongs under All only.
 */
export function boardCategory(raw: string | null | undefined): Exclude<BoardChip, "All"> | null {
  const v = (raw ?? "").trim().toLowerCase();
  if (v === "drainage") return "Drainage";
  if (v === "road" || v === "roads") return "Roads";
  if (v === "walkway" || v === "walkways") return "Walkways";
  if (v === "structure" || v === "structures") return "Structures";
  return null;
}
