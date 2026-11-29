"use client";

import { useEffect, useState, type ReactNode } from "react";
import {
  DIRECTIONS_CHOICE_CHANGED_EVENT,
  getStoredDirectionsChoice,
  requestDirections,
  type DirectionsChoice,
} from "@/lib/directions";

type DirectionsButtonProps = {
  lat: number;
  lng: number;
  label?: string;
  /** Classes for the main button. */
  className?: string;
  /** "inline" (default) keeps button + change link on one row; "block" stacks them. */
  layout?: "inline" | "block";
  children: ReactNode;
};

/**
 * The one "Get directions" button, used everywhere directions appear.
 * Clicking it asks the modal host for directions (modal, or straight to
 * a remembered choice). When a choice is remembered, a small "change"
 * link sits next to the button so the visitor can pick again.
 */
export default function DirectionsButton({
  lat,
  lng,
  label,
  className,
  layout = "inline",
  children,
}: DirectionsButtonProps) {
  const [stored, setStored] = useState<DirectionsChoice | null>(null);

  useEffect(() => {
    const refresh = () => setStored(getStoredDirectionsChoice());
    refresh();
    window.addEventListener(DIRECTIONS_CHOICE_CHANGED_EVENT, refresh);
    return () => window.removeEventListener(DIRECTIONS_CHOICE_CHANGED_EVENT, refresh);
  }, []);

  const open = () => requestDirections({ lat, lng, label });
  const change = () => requestDirections({ lat, lng, label, forceModal: true });

  const changeLink = stored ? (
    <button
      type="button"
      onClick={change}
      className="text-[11px] font-semibold text-text3 underline decoration-text3/50 underline-offset-2 transition-colors hover:text-primary"
    >
      change
    </button>
  ) : null;

  if (layout === "block") {
    return (
      <span className="block">
        <button type="button" onClick={open} className={className}>
          {children}
        </button>
        {changeLink ? <span className="mt-1.5 block text-center">{changeLink}</span> : null}
      </span>
    );
  }

  return (
    <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1">
      <button type="button" onClick={open} className={className}>
        {children}
      </button>
      {changeLink}
    </span>
  );
}
