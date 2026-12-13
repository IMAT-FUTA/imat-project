"use client";

import { useState, type ReactNode } from "react";
import { ChevronDown, SlidersHorizontal } from "lucide-react";

/**
 * Mobile filter panel: on phones the filter/search/action block lives
 * behind one compact "Filters" tap-to-open row, so the list content
 * starts right below the page header. Tap Filters to open the panel,
 * adjust, then tap Done (or Filters again) to close it. On desktop
 * (sm+) the toggle and Done button never render and the content is
 * always visible, exactly as before.
 */
export default function MobileFilterPanel({
  label = "Filters",
  badge = 0,
  summary,
  children,
}: {
  label?: string;
  /** Number of active filters — shown as a small count badge when > 0. */
  badge?: number;
  /** Short state shown on the toggle row, e.g. "12 shown". */
  summary?: ReactNode;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);

  return (
    <div>
      <button
        type="button"
        onClick={() => setOpen((current) => !current)}
        aria-expanded={open}
        aria-label={`${label}${badge > 0 ? `, ${badge} active` : ""}`}
        className="mb-3 flex w-full items-center gap-2 rounded-lg border border-soft bg-bg2 px-3 py-2.5 text-sm font-semibold text-textDefault sm:hidden"
      >
        <SlidersHorizontal size={16} className="shrink-0 text-text3" />
        <span className="flex-1 text-left">{label}</span>
        {badge > 0 && (
          <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1.5 text-[11px] font-bold text-white">
            {badge}
          </span>
        )}
        {summary}
        <ChevronDown
          size={16}
          className={`shrink-0 text-text3 transition-transform ${open ? "rotate-180" : ""}`}
        />
      </button>
      <div className={open ? "mb-4 sm:mb-0" : "hidden sm:block"}>
        {children}
        <button
          type="button"
          onClick={() => setOpen(false)}
          className="mt-1 w-full rounded-lg bg-primary px-4 py-2.5 text-sm font-bold text-white transition-colors hover:brightness-110 sm:hidden"
        >
          Done
        </button>
      </div>
    </div>
  );
}
