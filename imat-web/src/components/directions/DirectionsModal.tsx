"use client";

import { useEffect, useState } from "react";
import { Bike, Car, Footprints, MapPin, X } from "lucide-react";
import {
  MODE_BLURB,
  MODE_LABEL,
  TRAVEL_MODES,
  openDirectionsWindow,
  storeDirectionsChoice,
  type DirectionsChoice,
  type TravelMode,
} from "@/lib/directions";

type DirectionsModalProps = {
  open: boolean;
  lat: number;
  lng: number;
  label?: string;
  /** The mode the visitor saved before, if any (modal opened via "change"). */
  rememberedChoice?: DirectionsChoice | null;
  onClose: () => void;
};

const MODE_ICON: Record<TravelMode, typeof Footprints> = {
  foot: Footprints,
  bike: Bike,
  driving: Car,
};

/**
 * "Get directions" modal — one button everywhere, one explanation.
 * The visitor picks how they travel — Walking, Biking or Driving —
 * and the route draws on our own map in a floating window, from
 * wherever they are. "Remember my choice" stores the mode so later
 * clicks go straight there.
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
    // The route opens in the floating window, not a new tab — the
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
              Your saved mode is {MODE_LABEL[rememberedChoice]} — pick another one to change
              it.
            </p>
          ) : (
            <p className="mt-2 text-sm text-text2">
              How are you getting there? The route draws on our map, from wherever you are —
              even outside the school.
            </p>
          )}
        </div>

        <div className="space-y-3 p-5">
          {TRAVEL_MODES.map((mode) => {
            const Icon = MODE_ICON[mode];
            const isDefault = mode === "foot";
            return (
              <button
                key={mode}
                type="button"
                onClick={() => pick(mode)}
                className={`flex w-full items-start gap-3 rounded-lg px-4 py-3 text-left transition ${
                  isDefault
                    ? "bg-primary text-white hover:brightness-110"
                    : "border border-soft bg-surfaceStrong transition-colors hover:border-primary"
                }`}
              >
                <Icon size={18} className="mt-0.5 shrink-0" />
                <span>
                  <span className="block text-sm font-bold">{MODE_LABEL[mode]}</span>
                  <span
                    className={`mt-0.5 block text-xs leading-relaxed ${
                      isDefault ? "text-white/85" : "text-text2"
                    }`}
                  >
                    {MODE_BLURB[mode]}
                  </span>
                </span>
              </button>
            );
          })}

          <label className="flex cursor-pointer items-center gap-2 pt-1 text-sm font-semibold text-textDefault">
            <input
              type="checkbox"
              checked={remember}
              onChange={(e) => setRemember(e.target.checked)}
              className="h-4 w-4 accent-[#0f766e]"
            />
            Remember my choice
          </label>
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
