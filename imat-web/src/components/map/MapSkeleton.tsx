import { MapPin } from "lucide-react";

/**
 * Polished loading state for the map tabs: a map-shaped shimmer with a
 * short note, instead of a blank or grey box while the map and pins load.
 * Theme-aware tokens, phone-first, no new dependency (Tailwind's built-in
 * animate-pulse). Fills whatever sized parent it is placed in.
 */
export default function MapSkeleton() {
  return (
    <div
      className="relative flex h-full w-full items-center justify-center overflow-hidden bg-bg2"
      role="status"
      aria-label="Loading campus map"
    >
      {/* Faint pin dots, hinting at the pins on their way. */}
      <span className="absolute left-[16%] top-[28%] h-4 w-4 animate-pulse rounded-full bg-danger/30" />
      <span className="absolute left-[38%] top-[58%] h-4 w-4 animate-pulse rounded-full bg-warning/30 [animation-delay:150ms]" />
      <span className="absolute left-[62%] top-[26%] h-4 w-4 animate-pulse rounded-full bg-success/30 [animation-delay:300ms]" />
      <span className="absolute left-[78%] top-[62%] h-4 w-4 animate-pulse rounded-full bg-primary/30 [animation-delay:450ms]" />
      <span className="absolute left-[52%] top-[74%] h-4 w-4 animate-pulse rounded-full bg-danger/30 [animation-delay:600ms]" />
      {/* Zoom-control placeholder. */}
      <span className="absolute right-3 top-3 h-16 w-8 animate-pulse rounded-md bg-bg3" />
      {/* Centre note. */}
      <div className="relative flex flex-col items-center gap-3 px-4 text-center">
        <span className="flex h-12 w-12 items-center justify-center rounded-full bg-primary/10 text-primary">
          <MapPin size={22} />
        </span>
        <p className="text-sm font-bold text-textDefault">Loading campus map…</p>
        <p className="text-xs text-text3">Fetching the latest reports…</p>
        <span className="h-2 w-40 animate-pulse rounded-full bg-bg3" />
      </div>
    </div>
  );
}
