"use client";

import { RotateCcw, Search } from "lucide-react";
import {
  EVIDENCE_SORT_LABELS,
  isDefaultEvidenceFilters,
  type EvidenceFilterState,
  type EvidenceSort,
} from "@/lib/evidenceFilters";

export type EvidenceFilterOptions = {
  categories: string[];
  defects: Array<{ id: string; title: string }>;
  zones: Array<{ id: string; name: string }>;
};

type EvidenceFilterBarProps = {
  filters: EvidenceFilterState;
  onChange: (next: EvidenceFilterState) => void;
  options: EvidenceFilterOptions;
  resultCount: number;
  totalCount: number;
  /** Counts per category, shown in the dropdown as "Drainage (4)". */
  categoryCounts?: Record<string, number>;
  /** Dashboard manager only: show only items the signed-in member created.
      The public gallery never passes this, so it stays untouched. */
  mineOnly?: boolean;
  onMineOnlyChange?: (value: boolean) => void;
};

const selectClassName =
  "rounded-lg border border-soft bg-bg2 px-3 py-2 text-sm text-textDefault focus:border-primary focus:outline-none";

export default function EvidenceFilterBar({
  filters,
  onChange,
  options,
  resultCount,
  totalCount,
  categoryCounts,
  mineOnly,
  onMineOnlyChange,
}: EvidenceFilterBarProps) {
  const isDefault = isDefaultEvidenceFilters(filters);
  const set = <K extends keyof EvidenceFilterState>(key: K, value: EvidenceFilterState[K]) =>
    onChange({ ...filters, [key]: value });

  return (
    <div className="flex flex-wrap items-center gap-3">
      <label className="relative min-w-0 flex-1 basis-56">
        <span className="sr-only">Search evidence</span>
        <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-text3" />
        <input
          type="search"
          value={filters.query}
          onChange={(event) => set("query", event.target.value)}
          placeholder="Search title or description…"
          aria-label="Search evidence by title or description"
          className="w-full rounded-lg border border-soft bg-bg2 py-2 pl-9 pr-3 text-sm text-textDefault placeholder:text-text3 focus:border-primary focus:outline-none"
        />
      </label>
      <select
        value={filters.category}
        onChange={(event) => set("category", event.target.value)}
        aria-label="Filter evidence by category"
        className={selectClassName}
      >
        {options.categories.map((category) => (
          <option key={category} value={category}>
            {category === "All"
              ? `All categories${categoryCounts ? ` (${totalCount})` : ""}`
              : categoryCounts?.[category] !== undefined
                ? `${category} (${categoryCounts[category]})`
                : category}
          </option>
        ))}
      </select>
      <select
        value={filters.defectId}
        onChange={(event) => set("defectId", event.target.value)}
        aria-label="Filter evidence by linked defect"
        className={selectClassName}
      >
        <option value="all">All linked issues</option>
        <option value="unlinked">Unlinked</option>
        {options.defects.map((defect) => (
          <option key={defect.id} value={defect.id}>
            {defect.id} — {defect.title}
          </option>
        ))}
      </select>
      <select
        value={filters.zoneId}
        onChange={(event) => set("zoneId", event.target.value)}
        aria-label="Filter evidence by campus zone"
        className={selectClassName}
      >
        <option value="all">All zones</option>
        <option value="unlinked">Unlinked</option>
        {options.zones.map((zone) => (
          <option key={zone.id} value={zone.id}>
            {zone.name}
          </option>
        ))}
      </select>
      <select
        value={filters.sort}
        onChange={(event) => set("sort", event.target.value as EvidenceSort)}
        aria-label="Sort evidence"
        className={selectClassName}
      >
        {(Object.keys(EVIDENCE_SORT_LABELS) as EvidenceSort[]).map((sort) => (
          <option key={sort} value={sort}>
            {EVIDENCE_SORT_LABELS[sort]}
          </option>
        ))}
      </select>
      {!isDefault && (
        <button
          type="button"
          onClick={() =>
            onChange({ query: "", category: "All", defectId: "all", zoneId: "all", sort: "gallery" })
          }
          className="inline-flex items-center gap-1.5 rounded-lg border border-soft bg-bg2 px-3 py-2 text-sm font-semibold text-textDefault hover:border-primary hover:text-primary transition-colors"
        >
          <RotateCcw size={14} /> Clear filters
        </button>
      )}
      {onMineOnlyChange && (
        <button
          type="button"
          onClick={() => onMineOnlyChange(!mineOnly)}
          aria-pressed={mineOnly}
          className={`shrink-0 rounded-lg border px-3 py-2 text-xs font-bold transition-colors ${mineOnly ? "border-primary bg-primary/10 text-primary" : "border-soft bg-bg2 text-textDefault hover:border-primary"}`}
        >
          Mine only
        </button>
      )}
      <span className="text-sm text-text3">
        {resultCount} of {totalCount} item{totalCount === 1 ? "" : "s"}
      </span>
    </div>
  );
}
