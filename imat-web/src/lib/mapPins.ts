/**
 * Shared campus-map constants. Kept free of any Leaflet import so the
 * /map page (filters, legend, counts) can use them without pulling the
 * map library into the server render — Leaflet itself lives behind
 * next/dynamic with ssr:false in components/map/CampusMap.tsx.
 */

/** FUTA Akure campus centre (Obanla + Obakekere), from the campus research. */
export const CAMPUS_CENTER: [number, number] = [7.3037, 5.1388];
export const CAMPUS_ZOOM = 16;

export const MAP_STATUSES = [
  "reported",
  "assessed",
  "escalated",
  "acknowledged_by_works",
  "resolved",
] as const;

/**
 * Pin colours reuse the site's status tones (see publicStatusMeta in
 * lib/defects.ts): danger for reported/escalated, warning for assessed,
 * primary for works-notified, success for resolved. Escalated shares the
 * danger red with Reported, so the map renders it with a halo ring to
 * stay distinguishable (see pinIcon in CampusMap.tsx).
 */
export const STATUS_PIN_COLOR: Record<string, string> = {
  reported: "#b91c1c",
  assessed: "#d97706",
  escalated: "#b91c1c",
  acknowledged_by_works: "#0f766e",
  resolved: "#15803d",
};

/** Public-facing status labels, matching the issue tracker. */
export const MAP_STATUS_LABEL: Record<string, string> = {
  reported: "Reported",
  assessed: "Under Assessment",
  escalated: "Escalated",
  acknowledged_by_works: "Works Notified",
  resolved: "Resolved",
};
