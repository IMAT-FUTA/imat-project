"use client";

import { useEffect, useRef, useState } from "react";
import type * as Leaflet from "leaflet";
import "leaflet/dist/leaflet.css";
import { ExternalLink, Minus, Navigation, X } from "lucide-react";
import { CAMPUS_LANDMARKS } from "@/lib/landmarks";
import {
  MODE_LABEL,
  fetchOsrmRoute,
  formatDistance,
  formatDuration,
  googleMapsDirectionsUrl,
  navigatorDirectionsUrl,
  type DirectionsWindowRequest,
  type OsrmRoute,
} from "@/lib/directions";

const ROUTE_TIMEOUT_MS = 10000;
const GEO_TIMEOUT_MS = 10000;

/** Starting points when the visitor's location is unavailable or denied. */
const START_OPTION_IDS = [
  "north-gate",
  "sub",
  "senate",
  "engineering",
  "sports-complex",
  "aluta",
  "abiola",
  "campus-centre",
];

type Origin = { lat: number; lng: number; label: string };

type DirectionsWindowProps = {
  request: DirectionsWindowRequest;
  onClose: () => void;
};

/**
 * Floating directions window: the route (or the map) in a draggable
 * panel over the page, so the visitor keeps browsing the site while
 * following directions. No backdrop — the page behind stays fully
 * usable while the window is open or minimized. Minimize collapses it
 * to a small floating "Directions" pill (draggable; tap to restore).
 *
 * Two services run in this window:
 * - Our map: the route draws on our own Leaflet map, from the
 *   visitor's current location (or a campus starting point), with
 *   turn-by-turn steps from the free OSRM demo server. The header
 *   carries an "Open in Google Maps" link for full turn-by-turn/voice.
 * - FUTA Navigator: the 3D campus map by AgbejoyeEzekiel, in an
 *   iframe. Its first screen is a welcome page — the window shows a
 *   hint above the map (scroll down, tap "Get started", tap Continue
 *   on the sponsor screen, pick an avatar, then the route is waiting).
 *   The sponsor dialog does NOT auto-dismiss; it needs a Continue tap.
 *   The iframe is NEVER unmounted
 *   while the window is minimized: minimize only hides the panel
 *   (hidden class), so restoring keeps Navigator exactly where it
 *   was instead of dropping the visitor back at its beginning page.
 *   Google Maps never runs here — it opens in a new tab.
 *
 * Origin: the visitor's current location when they allow it, with a
 * campus-gate/landmark picker as fallback. The route comes from the
 * free OSRM demo server (no key, no billing); if it fails, the window
 * shows a designed panel with "Open in Google Maps" + Try again.
 */
export default function DirectionsWindow({ request, onClose }: DirectionsWindowProps) {
  const { service, mode, lat, lng, label } = request;
  const [minimized, setMinimized] = useState(false);
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  // The minimized pill docks at the top-centre by default, but the visitor
  // can drag it anywhere — same pointer pattern as the window header.
  const [pillPos, setPillPos] = useState<{ x: number; y: number } | null>(null);
  const pillMovedRef = useRef(false);
  const [origin, setOrigin] = useState<Origin | null>(null);
  const [originStatus, setOriginStatus] = useState<"locating" | "pick" | "ready">("locating");
  const [originNote, setOriginNote] = useState<string | null>(null);
  const [route, setRoute] = useState<OsrmRoute | null>(null);
  const [routeStatus, setRouteStatus] = useState<"idle" | "loading" | "ready" | "failed">("idle");
  const [attempt, setAttempt] = useState(0);
  const movedRef = useRef(false);
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<Leaflet.Map | null>(null);
  const routeLayerRef = useRef<Leaflet.LayerGroup | null>(null);

  const modeLabel = service === "own-map" ? MODE_LABEL[mode ?? "foot"] : "FUTA Navigator";
  const googleUrl = googleMapsDirectionsUrl(lat, lng);
  const navigatorUrl = navigatorDirectionsUrl(lat, lng, label);
  // "New tab" opens the service actually running in this window.
  const newTabUrl = service === "navigator" ? navigatorUrl : googleUrl;
  const newTabLabel = service === "navigator" ? "Open Navigator in a new tab" : "Open in Google Maps";

  // ── Origin: current location, with a campus picker as fallback ──────
  const locate = () => {
    setOriginStatus("locating");
    setOriginNote(null);
    if (!("geolocation" in navigator)) {
      setOriginNote("Your browser can't share its location — pick a starting point below.");
      setOriginStatus("pick");
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setOrigin({
          lat: position.coords.latitude,
          lng: position.coords.longitude,
          label: "Your location",
        });
        setOriginStatus("ready");
      },
      () => {
        setOriginNote(
          "We couldn't get your location — pick a starting point below, or try again.",
        );
        setOriginStatus("pick");
      },
      { enableHighAccuracy: true, timeout: GEO_TIMEOUT_MS, maximumAge: 60000 },
    );
  };

  // Only our map needs the visitor's location and an OSRM route —
  // Navigator finds its own way from the deep link.
  useEffect(() => {
    if (service !== "own-map") return;
    locate();
    // Once per window instance (the host remounts per request).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ── Route: OSRM, one retry, 10s per attempt (our map only) ────────
  useEffect(() => {
    if (service !== "own-map" || !origin) return;
    let cancelled = false;
    let current: AbortController | null = null;
    setRoute(null);
    setRouteStatus("loading");
    const attemptFetch = async (): Promise<OsrmRoute | null> => {
      const controller = new AbortController();
      current = controller;
      const timer = window.setTimeout(() => controller.abort(), ROUTE_TIMEOUT_MS);
      try {
        return await fetchOsrmRoute(mode ?? "foot", origin, { lat, lng }, controller.signal);
      } catch {
        return null;
      } finally {
        window.clearTimeout(timer);
      }
    };
    const load = async () => {
      let result: OsrmRoute | null = null;
      for (let i = 0; i < 2 && !result; i++) {
        if (cancelled) return;
        result = await attemptFetch();
      }
      if (cancelled) return;
      if (result) {
        setRoute(result);
        setRouteStatus("ready");
      } else {
        setRouteStatus("failed");
      }
    };
    load();
    return () => {
      cancelled = true;
      current?.abort();
    };
  }, [service, origin, mode, lat, lng, attempt]);

  // ── Base map (created once the origin is known; our map only) ─────
  useEffect(() => {
    if (service !== "own-map" || !origin || !mapContainerRef.current || mapRef.current) return;
    let cancelled = false;
    (async () => {
      const L = (await import("leaflet")).default;
      if (cancelled || !mapContainerRef.current) return;
      const map = L.map(mapContainerRef.current, { scrollWheelZoom: false }).setView([lat, lng], 16);
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 19,
        attribution: "© OpenStreetMap contributors",
      }).addTo(map);
      routeLayerRef.current = L.layerGroup().addTo(map);
      mapRef.current = map;
      // The window is fixed-position; make sure Leaflet measures the
      // container once it is actually laid out.
      window.requestAnimationFrame(() => map.invalidateSize());
    })();
    return () => {
      cancelled = true;
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
        routeLayerRef.current = null;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [origin]);

  // ── Route line + pins, redrawn whenever the route changes ───────────
  useEffect(() => {
    if (!route || !mapRef.current || !routeLayerRef.current) return;
    let cancelled = false;
    (async () => {
      const L = (await import("leaflet")).default;
      if (cancelled) return;
      const map = mapRef.current;
      const layer = routeLayerRef.current;
      if (!map || !layer) return;
      layer.clearLayers();
      const dot = (color: string) =>
        L.divIcon({
          className: "imat-route-dot",
          html: `<span style="display:block;width:16px;height:16px;border-radius:9999px;background:${color};border:2px solid #ffffff;box-shadow:0 1px 4px rgba(0,0,0,0.4)"></span>`,
          iconSize: [16, 16],
          iconAnchor: [8, 8],
        });
      const line = L.geoJSON(route.geometry as GeoJSON.LineString, {
        style: { color: "#0f766e", weight: 5, opacity: 0.9 },
      }).addTo(layer);
      const coords = route.geometry.coordinates;
      const start = coords[0];
      const end = coords[coords.length - 1];
      L.marker([start[1], start[0]], { icon: dot("#16a34a") })
        .addTo(layer)
        .bindPopup(origin?.label ?? "Start");
      L.marker([end[1], end[0]], { icon: dot("#0f766e") })
        .addTo(layer)
        .bindPopup(label ?? "Destination");
      map.fitBounds(line.getBounds(), { padding: [28, 28] });
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [route]);

  const onDragStart = (e: React.PointerEvent) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    const el = e.currentTarget as HTMLElement;
    const rect = el.getBoundingClientRect();
    const startX = e.clientX;
    const startY = e.clientY;
    const startLeft = rect.left;
    const startTop = rect.top;
    movedRef.current = false;
    const onMove = (ev: PointerEvent) => {
      const dx = ev.clientX - startX;
      const dy = ev.clientY - startY;
      if (Math.abs(dx) + Math.abs(dy) > 6) movedRef.current = true;
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const x = Math.min(Math.max(startLeft + dx, 8), Math.max(8, vw - Math.min(rect.width, 120)));
      const y = Math.min(Math.max(startTop + dy, 8), Math.max(8, vh - 56));
      setPos({ x, y });
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  const panelStyle: React.CSSProperties = pos
    ? { left: pos.x, top: pos.y }
    : // Fixed opening position: centred in the viewport, clamped by the
      // near-full-screen size on phones — never off-screen.
      { left: "50%", top: "50%", transform: "translate(-50%, -50%)" };

  const onPillDragStart = (e: React.PointerEvent) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    const el = e.currentTarget as HTMLElement;
    const rect = el.getBoundingClientRect();
    const startX = e.clientX;
    const startY = e.clientY;
    const startLeft = rect.left;
    const startTop = rect.top;
    pillMovedRef.current = false;
    const onMove = (ev: PointerEvent) => {
      const dx = ev.clientX - startX;
      const dy = ev.clientY - startY;
      if (Math.abs(dx) + Math.abs(dy) > 6) pillMovedRef.current = true;
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const x = Math.min(Math.max(startLeft + dx, 8), Math.max(8, vw - rect.width - 8));
      const y = Math.min(Math.max(startTop + dy, 8), Math.max(8, vh - rect.height - 8));
      setPillPos({ x, y });
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  const pillStyle: React.CSSProperties = pillPos
    ? { left: pillPos.x, top: pillPos.y }
    : { left: "50%", top: 12, transform: "translateX(-50%)" };

  /** Restore from minimized: the window was hidden, not unmounted, so
   * the route, steps and map position are exactly where they were —
   * Leaflet just needs a re-measure after being hidden. */
  const restore = () => {
    setMinimized(false);
    if (mapRef.current) {
      window.requestAnimationFrame(() => mapRef.current?.invalidateSize());
    }
  };

  const startOptions = START_OPTION_IDS.map((id) => CAMPUS_LANDMARKS.find((l) => l.id === id)).filter(
    (l): l is (typeof CAMPUS_LANDMARKS)[number] => Boolean(l),
  );

  // Minimize HIDES the window instead of unmounting it: the route,
  // steps, origin and Leaflet map all stay exactly where they were,
  // so restoring never re-fetches or restarts (the old iframe window
  // remounted on restore and dropped the visitor back at the start).
  // The pill docks at the TOP of the screen by default, fixed and
  // immediately visible, not the bottom — and it can be dragged
  // anywhere from there. A drag must not count as a tap to restore.
  return (
    <>
      {/* z-[1100]: above Leaflet's panes (200–700) and controls (1000),
          which paint in the root stacking context because
          .leaflet-container creates none of its own — at z-60 the window
          slid under the campus map and stayed there while scrolling. */}
      <section
        aria-label={`Directions to ${label ?? "defect"}`}
        className={`fixed z-[1100] flex h-[94vh] w-[94vw] flex-col overflow-hidden rounded-xl border border-soft bg-bg2 shadow-2xl shadow-black/40 sm:h-[min(680px,92vh)] sm:w-[min(720px,94vw)] ${
          minimized ? "hidden" : ""
        }`}
        style={panelStyle}
      >
      <header
        onPointerDown={onDragStart}
        className="flex shrink-0 cursor-grab touch-none select-none items-center gap-2 border-b border-soft bg-surfaceStrong px-3 py-2.5 active:cursor-grabbing"
      >
        <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-primary/15 text-primary">
          <Navigation size={14} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-bold text-textDefault">
            {label ?? "Directions"}
          </span>
          <span className="block text-[11px] font-semibold text-text3">
            {service === "navigator"
              ? "FUTA Navigator · 3D campus map by AgbejoyeEzekiel"
              : modeLabel}
          </span>
        </span>
        <a
          href={newTabUrl}
          target="_blank"
          rel="noreferrer"
          onPointerDown={(e) => e.stopPropagation()}
          className="inline-flex shrink-0 items-center gap-1 rounded-md border border-soft px-2 py-1 text-[11px] font-semibold text-text2 transition-colors hover:border-primary hover:text-primary"
          title={newTabLabel}
        >
          <ExternalLink size={11} />
          New tab
        </a>
        <button
          type="button"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={() => setMinimized(true)}
          aria-label="Minimize directions window"
          className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-soft text-text3 transition-colors hover:border-text3 hover:text-textDefault"
        >
          <Minus size={14} />
        </button>
        <button
          type="button"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={onClose}
          aria-label="Close directions window"
          className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-soft text-text3 transition-colors hover:border-text3 hover:text-textDefault"
        >
          <X size={14} />
        </button>
      </header>

      {service === "navigator" ? (
        <div className="flex min-h-0 flex-1 flex-col">
          <p className="shrink-0 border-b border-soft bg-surfaceStrong px-4 py-2.5 text-xs leading-relaxed text-text2">
            <span className="font-bold text-textDefault">First screen?</span> Scroll down,
            tap <span className="font-bold text-textDefault">“Get started”</span>, tap{" "}
            <span className="font-bold text-textDefault">Continue</span> on the sponsor
            screen, pick an avatar — then your route to {label ?? "this spot"} is waiting.
            The 3D map is by AgbejoyeEzekiel.
          </p>
          {/* The iframe stays mounted while the window is minimized —
              minimize only hides this panel (hidden class on the section
              above), so restoring keeps Navigator exactly where it was
              instead of dropping the visitor back at its welcome page. */}
          <div className="min-h-0 flex-1">
            <iframe
              src={navigatorUrl}
              title={`FUTA Navigator directions to ${label ?? "defect"}`}
              allow="geolocation"
              className="h-full w-full border-0"
            />
          </div>
        </div>
      ) : (
      <div className="min-h-0 flex-1 overflow-y-auto">
        {originStatus === "locating" ? (
          <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
            <p className="font-bold text-textDefault">Finding your location…</p>
            <p className="max-w-xs text-sm text-text2">
              We route from where you are, so the directions work even outside the school.
            </p>
          </div>
        ) : originStatus === "pick" ? (
          <div className="space-y-3 p-4">
            {originNote ? <p className="text-sm text-text2">{originNote}</p> : null}
            <button
              type="button"
              onClick={locate}
              className="w-full rounded-lg bg-primary px-4 py-2.5 text-sm font-bold text-white transition hover:brightness-110"
            >
              Use my current location
            </button>
            <p className="text-xs font-bold uppercase tracking-wide text-text3">
              Or start from a campus spot
            </p>
            <ul className="space-y-1">
              {startOptions.map((landmark) => (
                <li key={landmark.id}>
                  <button
                    type="button"
                    onClick={() => {
                      setOrigin({ lat: landmark.lat, lng: landmark.lng, label: landmark.name });
                      setOriginStatus("ready");
                    }}
                    className="flex w-full items-start gap-2 rounded-lg border border-soft bg-surfaceStrong px-3 py-2 text-left transition-colors hover:border-primary"
                  >
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-bold text-textDefault">
                        {landmark.name}
                      </span>
                      <span className="block text-xs text-text3">
                        {landmark.kind} · {landmark.zone}
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ) : (
          <>
            <div className="relative h-64 w-full shrink-0 sm:h-80">
              <div
                ref={mapContainerRef}
                className="absolute inset-0"
                role="application"
                aria-label={`Route map to ${label ?? "defect"}`}
              />
              {routeStatus === "loading" && (
                <div className="absolute inset-0 flex items-center justify-center bg-bg2/80 font-mono text-sm text-text3">
                  Finding the best route…
                </div>
              )}
            </div>

            {routeStatus === "ready" && route ? (
              <div className="p-4">
                <p className="text-sm font-bold text-textDefault">
                  {formatDistance(route.distance)} · {formatDuration(route.duration)}
                </p>
                <p className="mt-0.5 text-xs text-text3">
                  {modeLabel} from {origin?.label ?? "your location"} to {label ?? "the defect"}
                </p>
                <ol className="mt-3 space-y-2">
                  {route.steps.map((step, i) => (
                    <li key={i} className="flex items-start gap-3 text-sm">
                      <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-primary/15 text-[11px] font-bold text-primary">
                        {i + 1}
                      </span>
                      <span className="min-w-0 flex-1 text-textDefault">{step.instruction}</span>
                      <span className="shrink-0 text-xs font-semibold text-text3">
                        {formatDistance(step.distance)}
                      </span>
                    </li>
                  ))}
                </ol>
                <a
                  href={googleUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="mt-4 block rounded-md bg-primary px-4 py-2 text-center text-sm font-bold text-white"
                >
                  Open in Google Maps →
                </a>
              </div>
            ) : routeStatus === "failed" ? (
              <div className="flex flex-col items-center justify-center gap-3 p-6 text-center">
                <p className="font-bold text-textDefault">
                  We couldn&apos;t draw the route right now.
                </p>
                <p className="max-w-xs text-sm text-text2">
                  The free route service can be slow — try again, or open the route in Google
                  Maps instead.
                </p>
                <a
                  href={googleUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="rounded-md bg-primary px-4 py-2 text-sm font-bold text-white"
                >
                  Open in Google Maps →
                </a>
                <button
                  type="button"
                  onClick={() => setAttempt((a) => a + 1)}
                  className="rounded-md border border-soft px-4 py-2 text-sm font-semibold text-text2 transition-colors hover:border-text3 hover:text-textDefault"
                >
                  Try again
                </button>
              </div>
            ) : null}
          </>
        )}
      </div>
      )}
    </section>
      {minimized ? (
        <button
          type="button"
          onPointerDown={onPillDragStart}
          onClick={() => {
            if (pillMovedRef.current) return;
            restore();
          }}
          aria-label="Restore directions window"
          className="fixed z-[1100] inline-flex cursor-grab touch-none select-none items-center gap-2 rounded-full bg-primary px-4 py-2.5 text-sm font-bold text-white shadow-xl shadow-black/30 transition hover:brightness-110 active:cursor-grabbing"
          style={pillStyle}
        >
          <Navigation size={15} />
          Directions
          <span
            role="button"
            aria-label="Close directions"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              onClose();
            }}
            className="ml-1 inline-flex h-5 w-5 items-center justify-center rounded-full bg-white/20 transition-colors hover:bg-white/30"
          >
            <X size={12} />
          </span>
        </button>
      ) : null}
    </>
  );
}
