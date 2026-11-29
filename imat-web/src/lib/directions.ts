/**
 * Per-defect "Get directions" links.
 *
 * Two services, and the visitor picks between them in a modal:
 * - Google Maps works from anywhere, even outside the school. It opens
 *   straight to the route. It is the primary option.
 * - FUTA Navigator (https://futa-navigator.pages.dev) shows the campus
 *   in 3D with walking/biking/driving routes, but its live location only
 *   works while on campus, and it asks a few questions first (welcome,
 *   sponsor, avatar). Its share-link format was read from the site's own
 *   shipped code on 29 Nov 2026: `https://futa-navigator.pages.dev/#s=LNG,LAT&n=LABEL`
 *   (longitude FIRST — the app stores coordinates [lng, lat] internally).
 *   Opening such a link sets the spot as the destination in its 3D map.
 *
 * A visitor can tick "Remember my choice" in the modal; the choice is
 * stored in localStorage and later "Get directions" clicks go straight
 * to the chosen service. A small "change" affordance next to the button
 * re-opens the modal so the choice can be changed.
 */

export const FUTA_NAVIGATOR_URL = "https://futa-navigator.pages.dev";

export function navigatorDirectionsUrl(lat: number, lng: number, label?: string): string {
  const hash = `#s=${lng.toFixed(6)},${lat.toFixed(6)}` + (label ? `&n=${encodeURIComponent(label)}` : "");
  return `${FUTA_NAVIGATOR_URL}/${hash}`;
}

export function googleMapsDirectionsUrl(lat: number, lng: number): string {
  return `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`;
}

/**
 * Embed URL for the in-page floating directions window (no API key).
 * Google Maps embed honours an empty origin, so it routes from wherever
 * the visitor is; Navigator loads its 3D map with the spot as destination.
 */
export function googleMapsEmbedUrl(lat: number, lng: number): string {
  return `https://maps.google.com/maps?saddr=&daddr=${lat},${lng}&output=embed`;
}

export function directionsEmbedUrl(
  choice: DirectionsChoice,
  lat: number,
  lng: number,
  label?: string,
): string {
  return choice === "google"
    ? googleMapsEmbedUrl(lat, lng)
    : navigatorDirectionsUrl(lat, lng, label);
}

export type DirectionsChoice = "google" | "navigator";

export const DIRECTIONS_CHOICE_KEY = "imat_directions_choice";

/** Custom event a "Get directions" trigger dispatches; the modal host listens for it. */
export const DIRECTIONS_OPEN_EVENT = "imat:open-directions";

/** Event that opens the floating directions window with a chosen service. */
export const DIRECTIONS_WINDOW_EVENT = "imat:open-directions-window";

/** Dispatched when the stored choice changes, so buttons can update their "change" affordance. */
export const DIRECTIONS_CHOICE_CHANGED_EVENT = "imat:directions-choice-changed";

export type DirectionsRequest = {
  lat: number;
  lng: number;
  label?: string;
  /** Open the modal even when a choice is stored (the "change" path). */
  forceModal?: boolean;
};

export type DirectionsWindowRequest = {
  choice: DirectionsChoice;
  lat: number;
  lng: number;
  label?: string;
};

export function getStoredDirectionsChoice(): DirectionsChoice | null {
  if (typeof window === "undefined") return null;
  try {
    const value = window.localStorage.getItem(DIRECTIONS_CHOICE_KEY);
    return value === "google" || value === "navigator" ? value : null;
  } catch {
    return null;
  }
}

export function storeDirectionsChoice(choice: DirectionsChoice): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(DIRECTIONS_CHOICE_KEY, choice);
    window.dispatchEvent(new CustomEvent(DIRECTIONS_CHOICE_CHANGED_EVENT));
  } catch {
    // Storage unavailable (private mode, blocked) — directions still work,
    // the choice just isn't remembered.
  }
}

export function clearDirectionsChoice(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(DIRECTIONS_CHOICE_KEY);
    window.dispatchEvent(new CustomEvent(DIRECTIONS_CHOICE_CHANGED_EVENT));
  } catch {
    // Ignore — the modal still works without storage.
  }
}

/**
 * Open the floating directions window with a chosen service. The visitor
 * never leaves the page: the service loads embedded in a draggable
 * panel, and the "Open in new tab" link in its header is the only way
 * out (for full turn-by-turn/voice in the Google Maps app, or the full
 * Navigator). The host mounted in the root layout renders the window.
 */
export function openDirectionsWindow(
  choice: DirectionsChoice,
  lat: number,
  lng: number,
  label?: string,
): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent<DirectionsWindowRequest>(DIRECTIONS_WINDOW_EVENT, {
      detail: { choice, lat, lng, label },
    }),
  );
}

/**
 * Ask for directions to a spot. Any "Get directions" trigger — a React
 * button or a button inside a Leaflet popup — calls this; the single
 * host mounted in the root layout decides whether to show the modal or
 * go straight to a remembered choice (which opens the floating window
 * with that service).
 */
export function requestDirections(request: DirectionsRequest): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent<DirectionsRequest>(DIRECTIONS_OPEN_EVENT, { detail: request }));
}
