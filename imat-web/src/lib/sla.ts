// Shared SLA (service-level agreement) helpers. The targets come from the
// severity_criteria table (target_resolution_days: 90/60/30/7/1 for
// severity 1-5); SLA_TARGET_DAYS_FALLBACK is the seed copy used only when
// the live criteria cannot be read, so a failed fetch never blocks the
// overdue calculation.
import { severityLabel } from "./severity";

export const SLA_TARGET_DAYS_FALLBACK: Record<number, number> = {
  1: 90,
  2: 60,
  3: 30,
  4: 7,
  5: 1,
};

export type SlaCriteria = { severity_level: number; target_resolution_days: number };

export function targetDaysFor(
  severity: number,
  criteria: SlaCriteria[] | null | undefined
): number {
  const row = (criteria ?? []).find((c) => c.severity_level === severity);
  if (row && Number.isFinite(row.target_resolution_days)) {
    return row.target_resolution_days;
  }
  return SLA_TARGET_DAYS_FALLBACK[severity] ?? 30;
}

export function slaLabel(severity: number): string {
  return severityLabel(severity);
}

const DAY_MS = 24 * 60 * 60 * 1000;

export function defectDueDate(createdAt: string, targetDays: number): Date {
  return new Date(new Date(createdAt).getTime() + targetDays * DAY_MS);
}

/** A defect is overdue when it is not resolved and its target date has passed. */
export function isOverdue(
  defect: { status: string; created_at: string; severity: number },
  criteria: SlaCriteria[] | null | undefined,
  now: Date = new Date()
): boolean {
  if (defect.status === "resolved") return false;
  return now.getTime() > defectDueDate(defect.created_at, targetDaysFor(defect.severity, criteria)).getTime();
}

/** Whole days past the due date (0 when overdue by less than a day). */
export function daysOverdue(
  defect: { status: string; created_at: string; severity: number },
  criteria: SlaCriteria[] | null | undefined,
  now: Date = new Date()
): number {
  if (!isOverdue(defect, criteria, now)) return 0;
  const due = defectDueDate(defect.created_at, targetDaysFor(defect.severity, criteria));
  return Math.max(0, Math.floor((now.getTime() - due.getTime()) / DAY_MS));
}

/** Resolution time in days (fractional) from report to resolved_at. */
export function resolutionDays(createdAt: string, resolvedAt: string | null): number | null {
  if (!resolvedAt) return null;
  const ms = new Date(resolvedAt).getTime() - new Date(createdAt).getTime();
  if (!Number.isFinite(ms) || ms < 0) return null;
  return ms / DAY_MS;
}

export function average(values: number[]): number | null {
  if (values.length === 0) return null;
  return values.reduce((sum, v) => sum + v, 0) / values.length;
}

/** Human-readable duration: "6 minutes", "3.5 hours", "4.2 days". */
export function formatDurationDays(days: number | null): string {
  if (days === null || !Number.isFinite(days)) return "—";
  if (days < 1 / 24) {
    const minutes = Math.max(1, Math.round(days * 24 * 60));
    return `${minutes} minute${minutes === 1 ? "" : "s"}`;
  }
  if (days < 1) {
    const hours = Math.round(days * 24 * 10) / 10;
    return `${hours} hour${hours === 1 ? "" : "s"}`;
  }
  const rounded = Math.round(days * 10) / 10;
  return `${rounded} day${rounded === 1 ? "" : "s"}`;
}

export function formatDateShort(value: string | null | undefined): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}
