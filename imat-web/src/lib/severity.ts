// Shared severity vocabulary. The canonical names come from the
// severity_criteria seed (1 Cosmetic, 2 Minor, 3 Moderate, 4 Critical,
// 5 Emergency). Pages used to disagree — the masterlist filter said
// "Level 5 (Emergency)" while its badge said "LVL 5 (CRITICAL)", the
// detail page said "EMERGENCY" vs "CRITICAL" on the list, and Levels 1
// and 2 shared the badge word "MINOR". Every severity display goes
// through here now.

export const SEVERITY_LEVELS = [
  { level: 1, label: "Cosmetic" },
  { level: 2, label: "Minor" },
  { level: 3, label: "Moderate" },
  { level: 4, label: "Critical" },
  { level: 5, label: "Emergency" },
] as const;

export function severityLabel(level: number): string {
  return SEVERITY_LEVELS.find((s) => s.level === level)?.label ?? `Level ${level}`;
}

/** Short badge text, e.g. "LVL 5 (EMERGENCY)". */
export function severityBadgeText(level: number): string {
  return `LVL ${level} (${severityLabel(level).toUpperCase()})`;
}

/** Badge tone classes, matching the previous masterlist mapping. */
export function severityBadgeClass(level: number): string {
  if (level >= 5) return "badge badge-severity badge-danger font-mono";
  if (level === 4) return "badge badge-severity badge-warning font-mono";
  if (level === 3) return "badge badge-severity badge-info font-mono";
  return "badge badge-severity badge-neutral font-mono";
}

/** Filter-option label, e.g. "Level 5 (Emergency)". */
export function severityFilterLabel(level: number): string {
  return `Level ${level} (${severityLabel(level)})`;
}
