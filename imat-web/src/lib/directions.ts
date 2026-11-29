/**
 * Per-defect "Get directions" — three services, in this order:
 *
 * (1) Our map — the route is drawn by the OSRM demo server
 * (https://router.project-osrm.org — free, no key, no account, CORS
 * enabled, so the browser calls it directly). Travel modes are Walking,
 * Biking and Driving; OSRM routes from anywhere, so an off-campus
 * origin works fine. The route draws on our own Leaflet map in a
 * floating window with turn-by-turn steps.
 * (2) FUTA Navigator — the 3D campus map by AgbejoyeEzekiel
 * (https://futa-navigator.pages.dev), opened in the same floating
 * window as an iframe via its deep link #s=LNG,LAT&n=LABEL
 * (LONGITUDE first). Navigator shows a welcome screen first — the
 * visitor scrolls down, taps "Get started", picks an avatar, then the
 * route is waiting. There is NO supported way to skip that first
 * screen: Navigator's landing hides only when its own "Get started"
 * button is tapped (checked in its page source, 2026-11-29 — no URL
 * param, no query string and no stored flag skips it), so the modal
 * warns the visitor instead of pretending otherwise.
 * (3) Google Maps — opens in a NEW TAB via
 * https://www.google.com/maps/dir/?api=1&destination=LAT,LNG. No
 * iframe: Google sends X-Frame-Options: SAMEORIGIN on its embed URLs,
 * so a Google iframe can never render in the page.
 *
 * A visitor can tick "Remember my choice" in the modal; the chosen
 * service (and the travel mode, for our map) is stored in localStorage
 * and later "Get directions" clicks go straight there — the floating
 * window for our map / Navigator, a new tab for Google. A small
 * "change" affordance next to the button re-opens the modal.
 *
 * If OSRM fails (the demo is a courtesy service with no uptime
 * guarantee), the window falls back to a designed panel with an
 * "Open in Google Maps" button.
 */

export type TravelMode = "foot" | "bike" | "driving";

/** The three directions services, in the order the modal offers them. */
export type DirectionsService = "own-map" | "navigator" | "google";

/** The visitor's remembered directions choice: a service, plus the
 * travel mode when the service is our own map. */
export type DirectionsChoice = {
  service: DirectionsService;
  mode?: TravelMode;
};

export const TRAVEL_MODES: TravelMode[] = ["foot", "bike", "driving"];

export const MODE_LABEL: Record<TravelMode, string> = {
  foot: "Walking",
  bike: "Biking",
  driving: "Driving",
};

export const MODE_BLURB: Record<TravelMode, string> = {
  foot: "On foot — paths and walkways around the campus.",
  bike: "By bike — the roads you can cycle.",
  driving: "By car — driving roads, from anywhere.",
};

export const SERVICE_LABEL: Record<DirectionsService, string> = {
  "own-map": "Our map",
  navigator: "FUTA Navigator",
  google: "Google Maps",
};

/** Short explanation shown on each option card in the modal. */
export const SERVICE_BLURB: Record<DirectionsService, string> = {
  "own-map":
    "Our own map — the route draws right here on the site with turn-by-turn steps. Works from anywhere, even outside the school.",
  navigator:
    "FUTA Navigator — the 3D campus map. First screen: scroll down, tap “Get started”, tap Continue on the sponsor screen, pick an avatar, then your route is waiting.",
  google:
    "Google Maps — opens in a new tab, with full turn-by-turn and voice guidance in the Google Maps app.",
};

export function googleMapsDirectionsUrl(lat: number, lng: number): string {
  return `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`;
}

/**
 * FUTA Navigator deep link: the shared spot is the destination.
 * LONGITUDE first (#s=LNG,LAT), exactly as Navigator's own share links
 * build it — a LAT-first link would land somewhere else entirely.
 */
export function navigatorDirectionsUrl(lat: number, lng: number, label?: string): string {
  const base = `https://futa-navigator.pages.dev/#s=${lng},${lat}`;
  return label ? `${base}&n=${encodeURIComponent(label)}` : base;
}

// ── OSRM ───────────────────────────────────────────────────────────────────

const OSRM_BASE = "https://router.project-osrm.org/route/v1";

export type OsrmStep = {
  instruction: string;
  distance: number;
  duration: number;
};

export type OsrmRoute = {
  distance: number;
  duration: number;
  geometry: GeoJSON.LineString;
  steps: OsrmStep[];
};

type OsrmResponse = {
  code: string;
  routes?: Array<{
    distance: number;
    duration: number;
    geometry: GeoJSON.LineString;
    legs: Array<{
      steps: Array<{
        maneuver: { type: string; modifier?: string };
        name?: string;
        distance: number;
        duration: number;
      }>;
    }>;
  }>;
};

function modifierWord(modifier?: string): string {
  switch (modifier) {
    case "left":
      return "left";
    case "right":
      return "right";
    case "sharp left":
      return "sharp left";
    case "sharp right":
      return "sharp right";
    case "slight left":
      return "slight left";
    case "slight right":
      return "slight right";
    case "straight":
      return "straight ahead";
    case "uturn":
      return "around (U-turn)";
    default:
      return "";
  }
}

function stepInstruction(type: string, modifier: string | undefined, name: string): string {
  const onto = name ? ` onto ${name}` : "";
  const turn = modifierWord(modifier);
  switch (type) {
    case "depart":
      return name ? `Head out on ${name}` : "Head out";
    case "arrive":
      return "You have arrived at your destination";
    case "turn":
      return turn ? `Turn ${turn}${onto}` : `Turn${onto}`;
    case "new name":
      return name ? `Continue onto ${name}` : "Continue";
    case "continue":
      return name ? `Continue on ${name}` : "Continue straight";
    case "roundabout":
    case "rotary":
      return "At the roundabout, take the exit";
    case "merge":
      return `Merge${onto}`;
    case "on ramp":
      return `Take the ramp${onto}`;
    case "off ramp":
      return `Take the exit${onto}`;
    case "fork":
      return turn ? `Keep ${turn} at the fork${onto}` : `Keep going at the fork${onto}`;
    case "end of road":
      return turn ? `Turn ${turn}${onto}` : `Turn${onto}`;
    default:
      return name ? `Continue on ${name}` : "Continue";
  }
}

/**
 * Fetch a route from the OSRM demo server. Throws on a non-OK code, a
 * missing route, or a network/timeout failure. The caller retries once.
 */
export async function fetchOsrmRoute(
  mode: TravelMode,
  from: { lat: number; lng: number },
  to: { lat: number; lng: number },
  signal: AbortSignal,
): Promise<OsrmRoute> {
  const url =
    `${OSRM_BASE}/${mode}/${from.lng},${from.lat};${to.lng},${to.lat}` +
    `?overview=full&geometries=geojson&steps=true`;
  const res = await fetch(url, { signal });
  if (!res.ok) throw new Error(`OSRM ${res.status}`);
  const data = (await res.json()) as OsrmResponse;
  const route = data.code === "Ok" ? data.routes?.[0] : undefined;
  if (!route || !route.legs?.[0]) throw new Error("OSRM no route");
  const steps: OsrmStep[] = route.legs[0].steps.map((s) => ({
    instruction: stepInstruction(s.maneuver.type, s.maneuver.modifier, (s.name ?? "").trim()),
    distance: s.distance,
    duration: s.duration,
  }));
  return {
    distance: route.distance,
    duration: route.duration,
    geometry: route.geometry,
    steps,
  };
}

/** 683 m → "684 m"; 1250 m → "1.3 km". */
export function formatDistance(metres: number): string {
  if (metres < 1000) return `${Math.round(metres)} m`;
  return `${(metres / 1000).toFixed(1)} km`;
}

/** 133 s → "2 min"; 45 s → "1 min"; 3720 s → "1 h 2 min". */
export function formatDuration(seconds: number): string {
  const total = Math.round(seconds);
  if (total < 60) return "under a minute";
  const mins = Math.round(total / 60);
  if (mins < 60) return `${mins} min`;
  const hours = Math.floor(mins / 60);
  const rest = mins % 60;
  return rest > 0 ? `${hours} h ${rest} min` : `${hours} h`;
}

// ── Stored choice + events ─────────────────────────────────────────────────

export const DIRECTIONS_CHOICE_KEY = "imat_directions_choice";

/** Custom event a "Get directions" trigger dispatches; the modal host listens for it. */
export const DIRECTIONS_OPEN_EVENT = "imat:open-directions";

/** Event that opens the floating directions window with a chosen mode. */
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
  service: DirectionsService;
  mode?: TravelMode;
  lat: number;
  lng: number;
  label?: string;
};

function isTravelMode(value: unknown): value is TravelMode {
  return value === "foot" || value === "bike" || value === "driving";
}

function isService(value: unknown): value is DirectionsService {
  return value === "own-map" || value === "navigator" || value === "google";
}

/** Parse a stored choice. Legacy values (2026-11-29 OSRM rebuild) are
 * bare travel modes ("foot" | "bike" | "driving") — those meant our own
 * map, so they migrate to { service: "own-map", mode: <that> }. */
function parseStoredDirectionsChoice(value: string | null): DirectionsChoice | null {
  if (!value) return null;
  if (isTravelMode(value)) return { service: "own-map", mode: value };
  try {
    const parsed: unknown = JSON.parse(value);
    if (
      typeof parsed === "object" &&
      parsed !== null &&
      isService((parsed as { service?: unknown }).service)
    ) {
      const choice: DirectionsChoice = {
        service: (parsed as { service: DirectionsService }).service,
      };
      const mode = (parsed as { mode?: unknown }).mode;
      if (isTravelMode(mode)) choice.mode = mode;
      return choice;
    }
  } catch {
    // Not JSON and not a legacy mode — treat as no stored choice.
  }
  return null;
}

export function getStoredDirectionsChoice(): DirectionsChoice | null {
  if (typeof window === "undefined") return null;
  try {
    return parseStoredDirectionsChoice(window.localStorage.getItem(DIRECTIONS_CHOICE_KEY));
  } catch {
    return null;
  }
}

/** The stored travel mode for our map (stored choice, else Walking). */
export function getStoredDirectionsMode(): TravelMode {
  const stored = getStoredDirectionsChoice();
  return stored?.service === "own-map" && stored.mode ? stored.mode : "foot";
}

export function storeDirectionsChoice(choice: DirectionsChoice): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(DIRECTIONS_CHOICE_KEY, JSON.stringify(choice));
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
 * never leaves the page: our map draws the route on our own Leaflet map,
 * and Navigator runs in an iframe inside the same panel. The host
 * mounted in the root layout renders the window.
 */
export function openDirectionsWindow(
  service: DirectionsService,
  mode: TravelMode | undefined,
  lat: number,
  lng: number,
  label?: string,
): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent<DirectionsWindowRequest>(DIRECTIONS_WINDOW_EVENT, {
      detail: { service, mode, lat, lng, label },
    }),
  );
}

/** Google Maps always opens in a new tab — it can never run in an iframe. */
export function openGoogleDirections(lat: number, lng: number): void {
  if (typeof window === "undefined") return;
  window.open(googleMapsDirectionsUrl(lat, lng), "_blank", "noopener,noreferrer");
}

/**
 * Ask for directions to a spot. Any "Get directions" trigger — a React
 * button or a button inside a Leaflet popup — calls this; the single
 * host mounted in the root layout decides whether to show the modal or
 * go straight to a remembered service (floating window for our map or
 * Navigator, a new tab for Google).
 */
export function requestDirections(request: DirectionsRequest): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent<DirectionsRequest>(DIRECTIONS_OPEN_EVENT, { detail: request }));
}
