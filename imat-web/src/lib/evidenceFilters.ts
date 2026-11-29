import type { EvidenceGalleryItem } from "@/components/evidence/EvidenceGalleryGrid";

// Shared search / filter / sort for the evidence gallery. Both the public
// gallery (/evidence) and the dashboard manager (/dashboard/evidence) use
// these helpers so the two lists can never drift apart.

export type EvidenceSort = "gallery" | "newest" | "oldest" | "defect";

export const EVIDENCE_SORT_LABELS: Record<EvidenceSort, string> = {
  gallery: "Gallery order",
  newest: "Newest first",
  oldest: "Oldest first",
  defect: "By linked issue",
};

export type EvidenceFilterState = {
  query: string;
  category: string; // "All" = no filter
  defectId: string; // "all" | "unlinked" | a defect id (DEF-XXXXXX)
  zoneId: string; // "all" | "unlinked" | a campus zone id (uuid)
  sort: EvidenceSort;
};

export const DEFAULT_EVIDENCE_FILTERS: EvidenceFilterState = {
  query: "",
  category: "All",
  defectId: "all",
  zoneId: "all",
  sort: "gallery",
};

export function filterEvidenceItems<T extends EvidenceGalleryItem>(
  items: T[],
  filters: EvidenceFilterState,
): T[] {
  const q = filters.query.trim().toLowerCase();
  return items.filter((item) => {
    if (filters.category !== "All" && item.category !== filters.category) return false;
    if (filters.defectId === "unlinked") {
      if (item.defect_id) return false;
    } else if (filters.defectId !== "all" && item.defect_id !== filters.defectId) {
      return false;
    }
    if (filters.zoneId === "unlinked") {
      // No linked defect, or a linked defect with no zone — reachable here
      // either way so no item is ever hidden from every zone option.
      if (item.defect?.campus_zone_id) return false;
    } else if (filters.zoneId !== "all" && item.defect?.campus_zone_id !== filters.zoneId) {
      return false;
    }
    if (q && !`${item.title} ${item.description}`.toLowerCase().includes(q)) return false;
    return true;
  });
}

export function sortEvidenceItems<T extends EvidenceGalleryItem>(
  items: T[],
  sort: EvidenceSort,
): T[] {
  const copy = [...items];
  const createdAt = (item: T) => (item.created_at ? Date.parse(item.created_at) : 0);
  // The gallery's manual order: sort_order first, newest first within it.
  // This is the exact ordering the gallery used before sorting was added,
  // so it stays the default.
  const galleryOrder = (a: T, b: T) =>
    (a.sort_order ?? Number.MAX_SAFE_INTEGER) - (b.sort_order ?? Number.MAX_SAFE_INTEGER) ||
    createdAt(b) - createdAt(a);
  switch (sort) {
    case "newest":
      return copy.sort((a, b) => createdAt(b) - createdAt(a) || galleryOrder(a, b));
    case "oldest":
      return copy.sort((a, b) => createdAt(a) - createdAt(b) || galleryOrder(a, b));
    case "defect":
      return copy.sort((a, b) => {
        const at = a.defect?.title ?? "";
        const bt = b.defect?.title ?? "";
        if (!at && bt) return 1;
        if (at && !bt) return -1;
        return at.localeCompare(bt) || galleryOrder(a, b);
      });
    case "gallery":
    default:
      return copy.sort(galleryOrder);
  }
}

export function isDefaultEvidenceFilters(filters: EvidenceFilterState): boolean {
  return (
    filters.query.trim() === "" &&
    filters.category === "All" &&
    filters.defectId === "all" &&
    filters.zoneId === "all" &&
    filters.sort === "gallery"
  );
}
