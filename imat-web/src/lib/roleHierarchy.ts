export const ROLE_PRIORITY: Record<string, number> = {
  owner: 0,
  admin: 1,
  faculty_advisor: 2,
  president: 3,
  vice_president: 4,
  technical_officer: 5,
  documentation_officer: 6,
  field_officer: 7,
  advocacy_officer: 8,
  works_dept: 9,
  secretary: 10,
  financial_secretary: 11,
  hse_officer: 12,
  member: 13,
  applicant: 14,
};

export const ROLE_LABELS: Record<string, string> = {
  owner: "Owner",
  admin: "Admin",
  president: "President",
  vice_president: "Vice President",
  documentation_officer: "Documentation Officer",
  field_officer: "Field Officer",
  advocacy_officer: "Advocacy Officer",
  technical_officer: "Technical Officer",
  faculty_advisor: "Faculty Advisor",
  works_dept: "Works Dept Liaison",
  secretary: "Secretary",
  financial_secretary: "Financial Secretary",
  hse_officer: "HSE Officer",
  member: "Member",
  applicant: "Applicant",
};

export function toRoleLabel(role: string | null | undefined) {
  if (!role) return "Member";
  return ROLE_LABELS[role] ?? role.replace(/_/g, " ");
}

// One short plain-language sentence per role, explaining what the role
// does in IMAT. Shown under each position on the /apply form and next
// to each role in the accept / invite role pickers.
export const ROLE_DESCRIPTIONS: Record<string, string> = {
  owner: "Owns IMAT and manages owners and admins.",
  admin: "Runs the platform day to day and reviews applications.",
  faculty_advisor: "A staff adviser who guides the team.",
  president: "Leads IMAT and chairs the team.",
  vice_president: "Supports the president and steps in when needed.",
  technical_officer: "Assesses defects and checks repairs on site.",
  documentation_officer: "Keeps records, reports and evidence in order.",
  field_officer: "Reports and follows up defects out on campus.",
  advocacy_officer: "Speaks up for students and spreads the word about IMAT.",
  works_dept: "The Works Department contact for repairs.",
  secretary: "Takes minutes and keeps the team's correspondence.",
  financial_secretary: "Keeps the team's money records and dues.",
  hse_officer: "Looks after health, safety and environment on site visits.",
  member: "A general member who joins tasks and activities.",
  applicant: "Someone who has applied and is waiting for a decision.",
};

// Normalise a stored role preference to a platform role key, so the
// accept flow can tell whether the role being assigned is one the
// applicant actually applied for. New preferences are role keys
// already; old ones are the free-text labels the form used to offer.
const LEGACY_POSITION_LABEL_TO_ROLE: Record<string, string> = {
  "team coordinator": "president",
  "assistant coordinator": "vice_president",
  secretary: "secretary",
  "financial secretary": "financial_secretary",
  "director of assessments": "technical_officer",
  "director of advocacy & public relations": "advocacy_officer",
  "hse officer": "hse_officer",
  "general member": "member",
};

export function normalizeRolePreference(value: string | null | undefined): string | null {
  if (!value) return null;
  if (ROLE_LABELS[value]) return value;
  return LEGACY_POSITION_LABEL_TO_ROLE[value.trim().toLowerCase()] ?? null;
}

export function sortByRoleHierarchy<T extends { role: string; full_name?: string | null }>(rows: T[]) {
  return [...rows].sort((a, b) => {
    const byRole = (ROLE_PRIORITY[a.role] ?? 99) - (ROLE_PRIORITY[b.role] ?? 99);
    if (byRole !== 0) return byRole;

    const aName = (a.full_name ?? "").toLowerCase();
    const bName = (b.full_name ?? "").toLowerCase();
    return aName.localeCompare(bName);
  });
}

export function canAssignRole(actorRole: string | null | undefined, targetRole: string | null | undefined): boolean {
  if (!actorRole || !targetRole) return false;
  if (actorRole === "owner") return true;
  if (actorRole === "admin") return targetRole !== "owner" && targetRole !== "admin";
  return false;
}
