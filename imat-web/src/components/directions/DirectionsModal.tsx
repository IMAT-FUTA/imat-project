"use client";

import { useEffect, useState } from "react";
import { MapPin, X } from "lucide-react";
import {
  openDirectionsWindow,
  storeDirectionsChoice,
  type DirectionsChoice,
} from "@/lib/directions";

type DirectionsModalProps = {
  open: boolean;
  lat: number;
  lng: number;
  label?: string;
  /** The choice the visitor saved before, if any (modal opened via "change"). */
  rememberedChoice?: DirectionsChoice | null;
  onClose: () => void;
};

/**
 * "Get directions" modal — one button everywhere, one explanation.
 * Google Maps works from anywhere, even outside the school. FUTA
 * Navigator gives the 3D campus view and walking routes, but its live
 * location only works while on campus, and it asks a few questions
 * first. The visitor picks a service; "Remember my choice" stores it
 * so later clicks go straight there.
 */
export default function DirectionsModal({
  open,
  lat,
  lng,
  label,
  rememberedChoice,
  onClose,
}: DirectionsModalProps) {
  const [remember, setRemember] = useState(false);

  // Fresh checkbox every time the modal opens.
  useEffect(() => {
    if (open) setRemember(false);
  }, [open]);

  if (!open) {
    return null;
  }

  const pick = (choice: DirectionsChoice) => {
    if (remember) {
      storeDirectionsChoice(choice);
    }
    // The service opens in the floating window, not a new tab — the
    // visitor keeps browsing the site while following directions.
    openDirectionsWindow(choice, lat, lng, label);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label="Get directions">
      <button
        type="button"
        aria-label="Close directions dialog"
        onClick={onClose}
        className="absolute inset-0 bg-black/60 backdrop-blur-sm"
      />

      <div className="relative z-10 w-full max-w-md overflow-hidden rounded-xl border border-soft bg-bg2 shadow-2xl shadow-black/40">
        <div className="border-b border-soft p-5">
          <div className="flex items-start justify-between gap-3">
            <div className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-primary/30 bg-primary/15 text-primary">
              <MapPin size={18} />
            </div>
            <button
              type="button"
              onClick={onClose}
              className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-soft text-text3 transition-colors hover:border-text3 hover:text-textDefault"
              aria-label="Close"
            >
              <X size={14} />
            </button>
          </div>
          <h3 className="mt-4 text-lg font-bold text-textDefault">Get directions</h3>
          {label ? (
            <p className="mt-1 text-sm font-semibold text-text2">{label}</p>
          ) : null}
          {rememberedChoice ? (
            <p className="mt-2 text-sm text-text2">
              Your saved choice is{" "}
              {rememberedChoice === "google" ? "Google Maps" : "FUTA Navigator"} — pick
              another one to change it.
            </p>
          ) : (
            <p className="mt-2 text-sm text-text2">
              Two ways to get there — pick the one that fits where you are.
            </p>
          )}
        </div>

        <div className="space-y-3 p-5">
          <button
            type="button"
            onClick={() => pick("google")}
            className="block w-full rounded-lg bg-primary px-4 py-3 text-left text-white transition hover:brightness-110"
          >
            <span className="block text-sm font-bold">Google Maps</span>
            <span className="mt-0.5 block text-xs leading-relaxed text-white/85">
              Works from anywhere, even outside the school. Opens straight to the route.
            </span>
          </button>

          <button
            type="button"
            onClick={() => pick("navigator")}
            className="block w-full rounded-lg border border-soft bg-surfaceStrong px-4 py-3 text-left transition-colors hover:border-primary"
          >
            <span className="block text-sm font-bold text-textDefault">FUTA Navigator</span>
            <span className="mt-0.5 block text-xs leading-relaxed text-text2">
              The campus in 3D, with walking routes. Its live location only works while you
              are on campus, and it asks a few questions first.
            </span>
          </button>

          <label className="flex cursor-pointer items-center gap-2 pt-1 text-sm font-semibold text-textDefault">
            <input
              type="checkbox"
              checked={remember}
              onChange={(e) => setRemember(e.target.checked)}
              className="h-4 w-4 accent-[#0f766e]"
            />
            Remember my choice
          </label>

          <p className="text-xs leading-relaxed text-text3">
            3D campus map by AgbejoyeEzekiel · Map data © OpenStreetMap contributors.
          </p>
        </div>

        <div className="flex flex-wrap justify-end gap-2 border-t border-soft p-5">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-soft px-4 py-2 text-sm font-semibold text-text3 transition-colors hover:border-text3 hover:text-textDefault"
          >
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
}
