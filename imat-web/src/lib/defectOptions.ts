/**
 * Shared defect category / type options. The member field-assessment form
 * and the defect edit form both use these, so a new type added here shows
 * up in both places instead of drifting apart in two files.
 */
export const DEFECT_CATEGORIES = ["drainage", "road", "walkway", "structure", "other"] as const;
export type DefectCategory = (typeof DEFECT_CATEGORIES)[number];

export const DEFECT_TYPES: Record<string, string[]> = {
  drainage: ["Blocked Grate", "Damaged Interlocking", "Overgrown Culvert", "Collapsed Drain"],
  road: ["Pothole", "Cracked Surface", "Edge Failure", "Asphalt Bleeding"],
  walkway: ["Eroded Corridor", "Cracked Concrete", "Uneven Pavers", "Waterlogged Path"],
  structure: ["Wall Crack", "Roof Leak", "Exposed Rebar", "Foundation Settlement"],
  other: ["Unspecified"],
};

export const DEFECT_STATUSES = ["reported", "assessed", "escalated", "acknowledged_by_works", "resolved"] as const;
export type DefectStatus = (typeof DEFECT_STATUSES)[number];
