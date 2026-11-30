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
 * Pin colours are deliberately distinct hues, so no two statuses can be
 * confused at 20px on the pale map — and so a pin never blends into the
 * teal landmark diamonds. (The status badges elsewhere keep the site's
 * Tailwind tones; pins and the map legend use these hexes only.)
 * Escalated is purple and keeps its halo ring for a second cue.
 */
export const STATUS_PIN_COLOR: Record<string, string> = {
  reported: "#dc2626",
  assessed: "#d97706",
  escalated: "#7c3aed",
  acknowledged_by_works: "#2563eb",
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

/**
 * Group items by their exact original coordinates. The grouping is the
 * single source of truth for both the spread (below) and the grouped
 * pin popups/tooltips on the 2D map — a defect never hides under another
 * pin sharing its spot.
 */
export function groupByExactLocation<T extends { location_lat: number; location_lng: number }>(
  items: T[],
): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const key = `${item.location_lat},${item.location_lng}`;
    const group = groups.get(key);
    if (group) group.push(item);
    else groups.set(key, [item]);
  }
  return groups;
}

/**
 * Pins seeded at a landmark share its exact coordinates, so the last one
 * added hides the rest (and its colour). Spread exact duplicates onto a
 * deterministic ring so every pin stays visible with its true status
 * colour. Only exact duplicates move; every other pin keeps its real
 * coordinates. Pins are approximate zone locations anyway, so the nudge
 * changes nothing a visitor can act on.
 *
 * Ring radius 0.00035° (~39 m): at zoom 16 one pixel is ~2.4 m on this
 * campus, so two pins on the ring sit ~33 px apart centre-to-centre —
 * a clear gap between 20px pins (the old 0.00012° ring gave ~11 px and
 * the pins merged into one blob). Three on a ring sit ~28 px apart,
 * four ~23 px.
 */
export function spreadDuplicatePins<T extends { location_lat: number; location_lng: number }>(
  items: T[],
): T[] {
  const groups = groupByExactLocation(items);
  const out: T[] = [];
  for (const group of groups.values()) {
    if (group.length === 1) {
      out.push(group[0]);
      continue;
    }
    const radius = 0.00035; // ~39 m
    group.forEach((item, i) => {
      const angle = (2 * Math.PI * i) / group.length;
      out.push({
        ...item,
        location_lat: item.location_lat + Math.sin(angle) * radius,
        location_lng: item.location_lng + Math.cos(angle) * radius,
      });
    });
  }
  return out;
}
