"use client";

import { useEffect, useState } from "react";
import { Bike, Car, ExternalLink, Footprints, Map as MapIcon, MapPin, Navigation, X } from "lucide-react";
import {
  MODE_BLURB,
  MODE_LABEL,
  SERVICE_BLURB,
  SERVICE_LABEL,
  getStoredDirectionsMode,
  openDirectionsWindow,
  openGoogleDirections,
  storeDirectionsChoice,
  type DirectionsChoice,
  type DirectionsService,
  type TravelMode,
} from "@/lib/directions";

type DirectionsModalProps = {
  open: boolean;
  lat: number;
  lng: number;
  label?: string;
  /** The service the visitor saved before, if any (modal opened via "change"). */
  rememberedChoice?: DirectionsChoice | null;
  onClose: () => void;
};

const MODE_ICON: Record<TravelMode, typeof Footprints> = {
  foot: Footprints,
  bike: Bike,
  driving: Car,
};

const SERVICE_ICON: Record<DirectionsService, typeof MapIcon> = {
  "own-map": MapIcon,
  navigator: Navigation,
  google: ExternalLink,
};

const SERVICE_ORDER: DirectionsService[] = ["own-map", "navigator", "google"];

/**
 * "Get directions" modal — three ways to get there, in order:
 * (1) Our map — the route draws on our own map in a floating window,
 *     with turn-by-turn steps, from anywhere. The travel mode picker
 *     above the options applies to this one only.
 * (2) FUTA Navigator — the 3D campus map by AgbejoyeEzekiel, in the
 *     same floating window. Its first screen is a welcome page, so the
 *     option warns the visitor: scroll down, tap "Get started", tap
 *     Continue on the sponsor screen, pick an avatar, then the route is
 *     waiting. (There is no supported way to skip that first screen —
 *     checked in Navigator's own page source.)
 * (3) Google Maps — opens in a NEW TAB, with full turn-by-turn and
 *     voice guidance. It can never open inside the page: Google blocks
 *     its embed with X-Frame-Options: SAMEORIGIN.
 * "Remember my choice" stores the service (and the mode, for our map)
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
  const [mode, setMode] = useState<TravelMode>("foot");
  const [remember, setRemember] = useState(false);

  // Fresh state every time the modal opens; the mode starts from the
  // visitor's saved mode when they have one.
  useEffect(() => {
    if (open) {
      setMode(getStoredDirectionsMode());
      setRemember(false);
    }
  }, [open ]);

  if (!open) {
    return null;
  }

  const pick = (service: DirectionsService) => {
    if (remember) {
      storeDirectionsChoice(
        service === "own-map" ? { service, mode } : { service },
      );
    }
    if (service === "google") {
      // Google Maps opens in a new tab — never an iframe.
      openGoogleDirections(lat, lng);
    } else {
      // Our map and Navigator open in the floating window — the visitor
      // keeps browsing the site while following directions.
      openDirectionsWindow(service, service === "own-map" ? mode : undefined, lat, lng, label);
    }
    onClose();
  };

  // z-[1100]: above Leaflet's panes/controls (200–1000), which paint in
  // the root stacking context because .leaflet-container creates none of
  // its own — at z-50 the dialog hid under the campus map.
  return (
    <div className="fixed inset-0 z-[1100] flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label="Get directions">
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
              Your saved choice is {SERVICE_LABEL[rememberedChoice.service]}
              {rememberedChoice.service === "own-map" && rememberedChoice.mode
                ? ` (${MODE_LABEL[rememberedChoice.mode]})`
                : ""}
              {" "}— pick another one to change it.
            </p>
          ) : (
            <p className="mt-2 text-sm text-text2">
              Three ways to get there — pick the one that suits you.
            </p>
          )}
        </div>

        <div className="space-y-3 p-5">
          {/* Travel mode — applies to "Our map" only. */}
          <div>
            <p className="text-xs font-bold uppercase tracking-wide text-text3">
              How are you travelling? <span className="normal-case tracking-normal">(for Our map)</span>
            </p>
            <div className="mt-2 grid grid-cols-3 gap-2" role="group" aria-label="Travel mode">
              {(["foot", "bike", "driving"] as TravelMode[]).map((m) => {
                const Icon = MODE_ICON[m];
                const active = mode === m;
                return (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setMode(m)}
                    aria-pressed={active}
                    title={MODE_BLURB[m]}
                    className={`flex flex-col items-center gap-1 rounded-lg border px-2 py-2.5 text-xs font-bold transition-colors ${
                      active
                        ? "border-primary bg-primary text-white"
                        : "border-soft bg-surfaceStrong text-text2 hover:border-primary"
                    }`}
                  >
                    <Icon size={16} />
                    {MODE_LABEL[m]}
                  </button>
                );
              })}
            </div>
          </div>

          {SERVICE_ORDER.map((service, index) => {
            const Icon = SERVICE_ICON[service];
            const isDefault = service === "own-map";
            return (
              <button
                key={service}
                type="button"
                onClick={() => pick(service)}
                className={`flex w-full items-start gap-3 rounded-lg px-4 py-3 text-left transition ${
                  isDefault
                    ? "bg-primary text-white hover:brightness-110"
                    : "border border-soft bg-surfaceStrong transition-colors hover:border-primary"
                }`}
              >
                <span
                  className={`mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] font-bold ${
                    isDefault ? "bg-white/20 text-white" : "bg-primary/15 text-primary"
                  }`}
                >
                  {index + 1}
                </span>
                <Icon size={18} className="mt-0.5 shrink-0" />
                <span>
                  <span className="block text-sm font-bold">
                    {SERVICE_LABEL[service]}
                    {service === "google" ? " (opens in a new tab)" : ""}
                  </span>
                  <span
                    className={`mt-0.5 block text-xs leading-relaxed ${
                      isDefault ? "text-white/85" : "text-text2"
                    }`}
                  >
                    {SERVICE_BLURB[service]}
                  </span>
                  {service === "navigator" ? (
                    <span
                      className={`mt-1 block text-[11px] font-semibold ${
                        isDefault ? "text-white/70" : "text-text3"
                      }`}
                    >
                      3D campus map by AgbejoyeEzekiel
                    </span>
                  ) : null}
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
