"use client";

import { useCallback, useEffect, useState } from "react";
import DirectionsModal from "./DirectionsModal";
import DirectionsWindow from "./DirectionsWindow";
import {
  DIRECTIONS_OPEN_EVENT,
  DIRECTIONS_WINDOW_EVENT,
  getStoredDirectionsChoice,
  openDirectionsWindow,
  openGoogleDirections,
  type DirectionsChoice,
  type DirectionsRequest,
  type DirectionsWindowRequest,
} from "@/lib/directions";

/**
 * Single directions host for the whole site, mounted once in the root
 * layout. It listens for two events:
 * - `imat:open-directions` (any "Get directions" trigger): a remembered
 *   choice goes straight there — the floating window for our map or
 *   FUTA Navigator, a new tab for Google Maps — otherwise (or via the
 *   "change" affordance) the choice modal opens.
 * - `imat:open-directions-window` (a service was picked in the modal):
 *   renders the floating directions window — the service embedded in a
 *   draggable panel over the page, never a new tab. Google never
 *   arrives here; the modal opens it in a new tab directly.
 */
export default function DirectionsHost() {
  const [modalRequest, setModalRequest] = useState<DirectionsRequest | null>(null);
  const [rememberedChoice, setRememberedChoice] = useState<DirectionsChoice | null>(null);
  const [windowRequest, setWindowRequest] = useState<DirectionsWindowRequest | null>(null);

  const handleOpen = useCallback((event: Event) => {
    const detail = (event as CustomEvent<DirectionsRequest>).detail;
    if (!detail || typeof detail.lat !== "number" || typeof detail.lng !== "number") return;
    const stored = getStoredDirectionsChoice();
    if (stored && !detail.forceModal) {
      if (stored.service === "google") {
        openGoogleDirections(detail.lat, detail.lng);
      } else {
        openDirectionsWindow(stored.service, stored.mode, detail.lat, detail.lng, detail.label);
      }
      return;
    }
    setRememberedChoice(stored);
    setModalRequest(detail);
  }, []);

  const handleWindow = useCallback((event: Event) => {
    const detail = (event as CustomEvent<DirectionsWindowRequest>).detail;
    if (!detail || typeof detail.lat !== "number" || typeof detail.lng !== "number") return;
    setWindowRequest(detail);
  }, []);

  useEffect(() => {
    window.addEventListener(DIRECTIONS_OPEN_EVENT, handleOpen);
    window.addEventListener(DIRECTIONS_WINDOW_EVENT, handleWindow);
    return () => {
      window.removeEventListener(DIRECTIONS_OPEN_EVENT, handleOpen);
      window.removeEventListener(DIRECTIONS_WINDOW_EVENT, handleWindow);
    };
  }, [handleOpen, handleWindow]);

  return (
    <>
      {modalRequest ? (
        <DirectionsModal
          open
          lat={modalRequest.lat}
          lng={modalRequest.lng}
          label={modalRequest.label}
          rememberedChoice={rememberedChoice}
          onClose={() => setModalRequest(null)}
        />
      ) : null}
      {windowRequest ? (
        <DirectionsWindow
          key={`${windowRequest.service}:${windowRequest.mode ?? ""}:${windowRequest.lat}:${windowRequest.lng}`}
          request={windowRequest}
          onClose={() => setWindowRequest(null)}
        />
      ) : null}
    </>
  );
}
