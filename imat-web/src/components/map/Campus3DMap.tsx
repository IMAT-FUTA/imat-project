"use client";

import { useEffect, useRef, useState } from "react";
import "maplibre-gl-v5/dist/maplibre-gl.css";
import {
  CAMPUS_CENTER,
  MAP_STATUS_LABEL,
  STATUS_PIN_COLOR,
  spreadDuplicatePins,
} from "@/lib/mapPins";
import { CAMPUS_LANDMARKS } from "@/lib/landmarks";
import { escapeHtml, type MapDefect } from "@/components/map/CampusMap";
import MapSkeleton from "@/components/map/MapSkeleton";

/**
 * Our own 3D campus view — no third-party app inside it. MapLibre GL with
 * the OpenFreeMap liberty style (free, no key). The style's building-3d
 * layer is a fill-extrusion driven by the tiles' render_height, so OSM
 * buildings render in 3D once the map is pitched. No onboarding, no
 * directions in here: the tab just shows the campus in 3D with the defect
 * locations pinpointed, the same pins as the 2D map.
 *
 * Renderer: MapLibre v5 for every device (the aliased "maplibre-gl-v5"
 * dependency). v6 was the default on WebGL2, but its worker loads without
 * error yet never answers tile messages at runtime in a production build:
 * the map fires "load" (which only means style + TileJSON arrived, not
 * tiles) and then sits blank — pale style background, no tiles, no pins,
 * no error — on every device. v5 inlines its worker in the bundle as a
 * blob: URL, so it works under the existing CSP (worker-src 'self' blob:)
 * with no worker file to resolve. v5 renders the same style, pins and
 * popups, and it is also the last version with WebGL1 support, so
 * low-end phones keep working. The stylesheet imported above is the v5
 * one, paired with the v5 runtime. The committed v6 worker copy in
 * public/ is left in place (harmless, unused now).
 *
 * Blank-map root cause (found Nov 2026 via a temporary on-screen
 * diagnostics readout, since removed): the map was healthy — v5, WebGL2,
 * loaded, tiles loaded, 24 markers — but its container measured 1102x0.
 * The container carried `absolute inset-0`, and MapLibre's own stylesheet
 * sets `.maplibregl-map { position: relative }`, which beat the Tailwind
 * `.absolute` class (same specificity; unlayered library CSS wins over
 * layered utilities, and the dynamic chunk's CSS loads after the global
 * CSS anyway). With position relative, `inset: 0` stopped stretching the
 * element, and with only absolutely-positioned children it collapsed to
 * zero height — so the map's viewport was 0 tall, nothing could paint,
 * and no error fired. Fixed by making the container an in-flow `h-full`
 * div (the layout MapLibre expects) inside a wrapper whose height is set
 * in plain CSS (`.map-3d-wrap` in globals.css), plus a `resize()` after
 * layout settles so the map re-measures if it was ever created sizeless.
 *
 * Watchdog: "load" does not wait for tiles, so a stalled tile fetch used
 * to present as a silent blank instead of a failure panel. After "load"
 * we now wait ~8s and check `areTilesLoaded()` — if the tiles still have
 * not arrived, the panel says so (fail reason "tiles") instead of the map
 * sitting blank. Post-load errors are logged, not swallowed, and a lost
 * WebGL context gets its own fail reason.
 */
const OFM_STYLE = "https://tiles.openfreemap.org/styles/liberty";

/** Minimal surface of MapLibre used here — shared by the v5 and v6 modules. */
interface LngLatBoundsLike {
  extend(lngLat: [number, number]): LngLatBoundsLike;
}
interface PopupLike {
  setHTML(html: string): PopupLike;
}
interface MarkerLike {
  setLngLat(lngLat: [number, number]): MarkerLike;
  setPopup(popup: PopupLike): MarkerLike;
  addTo(map: MapLike): MarkerLike;
  remove(): void;
}
interface MapLike {
  addControl(control: unknown, position?: string): void;
  /** True once every visible tile has loaded (false while tiles are still arriving). */
  areTilesLoaded(): boolean;
  /** Re-measure the container and resize the canvas (call after layout settles). */
  resize(): void;
  on(type: string, listener: (e: unknown) => void): void;
  off(type: string, listener: (e: unknown) => void): void;
  remove(): void;
  fitBounds(
    bounds: LngLatBoundsLike,
    options: { padding: number; maxZoom: number; duration: number },
  ): void;
}
interface MapLibreLike {
  Map: new (options: {
    container: HTMLElement;
    style: string;
    center: [number, number];
    zoom: number;
    pitch: number;
    maxPitch: number;
  }) => MapLike;
  Marker: new (options: { element: HTMLElement }) => MarkerLike;
  Popup: new (options: { offset: number; closeButton: boolean }) => PopupLike;
  NavigationControl: new (options: { visualizePitch: boolean }) => unknown;
  LngLatBounds: new () => LngLatBoundsLike;
}

/** 2 = WebGL2, 1 = WebGL1 only, 0 = no WebGL at all. */
function getWebGLVersion(): 2 | 1 | 0 {
  try {
    const canvas = document.createElement("canvas");
    if (canvas.getContext("webgl2")) return 2;
    if (canvas.getContext("webgl") || canvas.getContext("experimental-webgl")) return 1;
    return 0;
  } catch {
    return 0;
  }
}

type FailReason = "none" | "webgl" | "timeout" | "error" | "init" | "tiles" | "webglcontext";

const FAIL_COPY: Record<
  Exclude<FailReason, "none">,
  { title: string; body: string; retry: boolean }
> = {
  webgl: {
    title: "This device can't show the 3D map.",
    body: "Your device doesn't support the 3D view — the 2D map has the same defects pinned.",
    retry: false,
  },
  timeout: {
    title: "The 3D map couldn't load.",
    body: "The map is taking too long to load — check your connection and try again.",
    retry: true,
  },
  error: {
    title: "The 3D map couldn't load.",
    body: "The map server didn't respond — check your connection and try again.",
    retry: true,
  },
  init: {
    title: "The 3D map couldn't start.",
    body: "Something went wrong starting the 3D view — try again, or use the 2D map.",
    retry: true,
  },
  tiles: {
    title: "The 3D map couldn't load its tiles.",
    body: "The map itself loaded, but its tiles didn't arrive — check your connection and try again, or use the 2D map.",
    retry: true,
  },
  webglcontext: {
    title: "The 3D map stopped drawing.",
    body: "The 3D view lost its graphics context — try again, or use the 2D map.",
    retry: true,
  },
};

function pinElement(status: string): HTMLDivElement {
  const color = STATUS_PIN_COLOR[status] ?? "#525252";
  const el = document.createElement("div");
  const shadow =
    status === "escalated"
      ? "box-shadow:0 0 0 4px rgba(124,58,237,0.35), 0 1px 4px rgba(0,0,0,0.4);"
      : "box-shadow:0 1px 4px rgba(0,0,0,0.4);";
  el.style.cssText = `width:20px;height:20px;border-radius:9999px;background:${color};border:2px solid #ffffff;${shadow}cursor:pointer`;
  return el;
}

function landmarkElement(): HTMLDivElement {
  const el = document.createElement("div");
  el.style.cssText =
    "width:20px;height:20px;background:#0f766e;border:2px solid #ffffff;box-shadow:0 1px 4px rgba(0,0,0,0.4);transform:rotate(45deg);border-radius:4px;display:flex;align-items:center;justify-content:center;cursor:pointer";
  el.innerHTML =
    '<span style="display:block;width:6px;height:6px;background:#ffffff;border-radius:9999px;"></span>';
  return el;
}

function defectPopupHtml(d: MapDefect): string {
  const label = MAP_STATUS_LABEL[d.status] ?? d.status;
  return (
    `<div style="min-width:200px">` +
    `<div style="font-weight:700;font-size:14px;line-height:1.3;margin-bottom:4px">${escapeHtml(d.title)}</div>` +
    `<div style="font-size:12px;color:#525252;margin-bottom:2px">${escapeHtml(label)}${d.zoneName ? ` · ${escapeHtml(d.zoneName)}` : ""}</div>` +
    `<div style="font-size:12px;color:#525252;margin-bottom:8px">${escapeHtml(d.category)} · ${escapeHtml(d.id)}</div>` +
    `<a href="/issues/${encodeURIComponent(d.id)}" style="font-size:13px;font-weight:700;color:#0f766e">View issue →</a>` +
    `</div>`
  );
}

function landmarkPopupHtml(landmark: (typeof CAMPUS_LANDMARKS)[number]): string {
  return (
    `<div style="min-width:200px">` +
    `<div style="font-weight:700;font-size:14px;line-height:1.3;margin-bottom:4px">${escapeHtml(landmark.name)}</div>` +
    `<div style="font-size:12px;color:#525252;margin-bottom:2px">${escapeHtml(landmark.kind)} · ${escapeHtml(landmark.zone)}</div>` +
    `<div style="font-size:12px;color:#525252">${escapeHtml(landmark.blurb)}</div>` +
    `</div>`
  );
}

export default function Campus3DMap({
  defects,
  landmarksVisible,
  onShow2D,
}: {
  defects: MapDefect[];
  landmarksVisible: boolean;
  /** Switch the /map page back to the 2D tab (shown in the load-failure panel). */
  onShow2D?: () => void;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MapLike | null>(null);
  const mlRef = useRef<MapLibreLike | null>(null);
  const markersRef = useRef<MarkerLike[]>([]);
  const fittedRef = useRef(false);
  const loadedRef = useRef(false);
  const [loaded, setLoaded] = useState(false);
  const [failReason, setFailReason] = useState<FailReason>("none");
  const [mapKey, setMapKey] = useState(0);
  // Diagnostic only: the last MapLibre error and how far loading got, shown
  // in the fail panel so the real failure is visible instead of the generic
  // "map server didn't respond" copy. No behaviour change.
  const [errorDetail, setErrorDetail] = useState<string | null>(null);
  const [stage, setStage] = useState("waiting for style");
  const stageRef = useRef("waiting for style");
  // Post-load tile watchdog timer id (a ref so retry() can clear it too).
  const tileWatchdogRef = useRef<number | undefined>(undefined);

  useEffect(() => {
    let cancelled = false;
    let map: MapLike | null = null;
    let loadTimer: number | undefined;
    const setStageIfChanged = (next: string) => {
      if (stageRef.current !== next && !cancelled) {
        stageRef.current = next;
        setStage(next);
      }
    };
    const onError = (e: unknown) => {
      if (cancelled) return;
      if (loadedRef.current) {
        // "load" already fired, so this cannot flip the panel — but it
        // must not vanish either: a tile failing after load is exactly
        // the kind of thing that leaves a blank map, so log it.
        const ev = e as { error?: { message?: string } };
        console.error("[3d-map] post-load error:", ev.error?.message ?? "unknown error");
        return;
      }
      // Stop the 15s timer: without this it still fires after the error
      // and overwrites the "error" reason with "timeout" (the panel body
      // flipped to "taking too long" ~20s after the real error).
      if (loadTimer !== undefined) window.clearTimeout(loadTimer);
      const ev = e as {
        error?: { message?: string; status?: number };
        sourceId?: string;
        tile?: { z?: number; x?: number; y?: number };
      };
      const parts = [ev.error?.message ?? "unknown error"];
      if (typeof ev.error?.status === "number") parts.push(`HTTP ${ev.error.status}`);
      if (ev.sourceId) parts.push(`source: ${ev.sourceId}`);
      if (ev.tile && ev.tile.z !== undefined) {
        parts.push(`tile ${ev.tile.z}/${ev.tile.x}/${ev.tile.y}`);
      }
      const detail = parts.join(" · ").slice(0, 200);
      console.error("[3d-map]", detail);
      // Detail first, so the panel can show it with the fail reason.
      setErrorDetail(detail);
      setFailReason("error");
    };
    const onStyleLoad = () => {
      setStageIfChanged("style loaded");
    };
    const onSourceData = (e: unknown) => {
      const ev = e as { sourceId?: string };
      setStageIfChanged(
        ev.sourceId ? `source data received (${ev.sourceId})` : "source data received",
      );
    };
    const onWebGLContextLost = () => {
      if (cancelled) return;
      // A lost GL context stops all drawing with no "error" event, so it
      // used to present as the same silent blank. Fail honestly instead.
      if (tileWatchdogRef.current !== undefined) {
        window.clearTimeout(tileWatchdogRef.current);
        tileWatchdogRef.current = undefined;
      }
      console.error("[3d-map] webglcontextlost");
      setErrorDetail("graphics context lost");
      setFailReason("webglcontext");
    };
    async function init() {
      if (!containerRef.current) return;
      // No WebGL at all — say so honestly instead of spinning forever.
      const version = getWebGLVersion();
      if (version === 0) {
        if (!cancelled) setFailReason("webgl");
        return;
      }
      try {
        // v5 for every device: v6's worker loads without error yet never
        // answers tile messages at runtime in a production build, so the
        // map reported "loaded" and then sat blank. v5 inlines its worker
        // as a blob: URL (no worker file to resolve) and renders the same
        // style, pins and popups — and it still supports WebGL1, so
        // low-end phones keep working. See the header comment.
        const ml = (await import("maplibre-gl-v5")) as unknown as MapLibreLike;
        if (cancelled || !containerRef.current) return;
        mlRef.current = ml;
        loadedRef.current = false;
        // A stalled style/tiles fetch never fires "load" — the 15s timeout
        // is what stops the skeleton from spinning forever (seen on a real
        // phone: ~2 minutes on "Loading campus map…"). A tile/style error
        // before first load fails the same way.
        loadTimer = window.setTimeout(() => {
          if (!loadedRef.current && !cancelled) setFailReason("timeout");
        }, 15000);
        const created = new ml.Map({
          container: containerRef.current,
          style: OFM_STYLE,
          center: [CAMPUS_CENTER[1], CAMPUS_CENTER[0]],
          zoom: 16,
          pitch: 60,
          maxPitch: 75,
        });
        created.addControl(
          new ml.NavigationControl({ visualizePitch: true }),
          "top-right",
        );
        // Re-measure once layout has settled: the map sizes its canvas
        // from the container at creation, and if the container had no size
        // yet it would keep a 0-height viewport and paint nothing.
        requestAnimationFrame(() => {
          if (!cancelled) created.resize();
        });
        created.on("load", () => {
          loadedRef.current = true;
          if (loadTimer !== undefined) window.clearTimeout(loadTimer);
          if (!cancelled) setLoaded(true);
          // The container has its final size by now — re-measure so the
          // canvas matches it before the tiles arrive.
          created.resize();
          // "load" fires on style + TileJSON only — it does NOT wait for
          // tiles. If the tiles never arrive, the map sits blank with no
          // error, so check a few seconds later and fail honestly.
          tileWatchdogRef.current = window.setTimeout(() => {
            if (cancelled) return;
            if (!created.areTilesLoaded()) {
              const detail = "tiles not loaded 8s after map load";
              console.error("[3d-map]", detail);
              setErrorDetail(detail);
              setFailReason("tiles");
            }
          }, 8000);
        });
        created.on("error", onError);
        created.on("style.load", onStyleLoad);
        created.on("sourcedata", onSourceData);
        created.on("webglcontextlost", onWebGLContextLost);
        map = created;
        mapRef.current = created;
      } catch {
        // Covers a constructor that throws (e.g. GPU init failure) and a
        // failed dynamic import of the map library itself.
        if (loadTimer !== undefined) window.clearTimeout(loadTimer);
        if (!cancelled) setFailReason("init");
      }
    }
    void init();
    return () => {
      cancelled = true;
      if (loadTimer !== undefined) window.clearTimeout(loadTimer);
      if (tileWatchdogRef.current !== undefined) {
        window.clearTimeout(tileWatchdogRef.current);
        tileWatchdogRef.current = undefined;
      }
      if (map) {
        map.off("error", onError);
        map.off("style.load", onStyleLoad);
        map.off("sourcedata", onSourceData);
        map.off("webglcontextlost", onWebGLContextLost);
        map.remove();
      }
      for (const marker of markersRef.current) marker.remove();
      markersRef.current = [];
      mapRef.current = null;
      mlRef.current = null;
    };
    // mapKey is the retry signal: bumping it re-creates the map cleanly.
  }, [mapKey]);

  // Rebuild the pins whenever the defects or the landmark toggle change.
  useEffect(() => {
    const map = mapRef.current;
    const ml = mlRef.current;
    if (!map || !ml || !loaded) return;
    for (const marker of markersRef.current) marker.remove();
    markersRef.current = [];
    const placed = spreadDuplicatePins(defects);
    for (const d of placed) {
      const popup = new ml.Popup({ offset: 12, closeButton: true }).setHTML(
        defectPopupHtml(d),
      );
      const marker = new ml.Marker({ element: pinElement(d.status) })
        .setLngLat([d.location_lng, d.location_lat])
        .setPopup(popup)
        .addTo(map);
      markersRef.current.push(marker);
    }
    if (landmarksVisible) {
      for (const landmark of CAMPUS_LANDMARKS) {
        const popup = new ml.Popup({ offset: 12, closeButton: true }).setHTML(
          landmarkPopupHtml(landmark),
        );
        const marker = new ml.Marker({ element: landmarkElement() })
          .setLngLat([landmark.lng, landmark.lat])
          .setPopup(popup)
          .addTo(map);
        markersRef.current.push(marker);
      }
    }
    if (!fittedRef.current && placed.length > 0) {
      fittedRef.current = true;
      const bounds = new ml.LngLatBounds();
      for (const d of placed) bounds.extend([d.location_lng, d.location_lat]);
      map.fitBounds(bounds, { padding: 60, maxZoom: 16, duration: 0 });
    }
  }, [defects, landmarksVisible, loaded]);

  const retry = () => {
    fittedRef.current = false;
    loadedRef.current = false;
    if (tileWatchdogRef.current !== undefined) {
      window.clearTimeout(tileWatchdogRef.current);
      tileWatchdogRef.current = undefined;
    }
    stageRef.current = "waiting for style";
    setStage("waiting for style");
    setErrorDetail(null);
    setFailReason("none");
    setLoaded(false);
    setMapKey((k) => k + 1);
  };

  const fail = failReason === "none" ? null : FAIL_COPY[failReason];

  return (
    <div className="map-3d-wrap relative w-full">
      <div
        ref={containerRef}
        className="h-full w-full"
        role="application"
        aria-label="3D campus map of reported defects and landmarks"
      />
      {!loaded && failReason === "none" && (
        <div className="absolute inset-0">
          <MapSkeleton />
        </div>
      )}
      {fail && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-bg2 p-6 text-center">
          <p className="font-bold text-textDefault">{fail.title}</p>
          <p className="max-w-xs text-sm text-text2">{fail.body}</p>
          {errorDetail ? (
            <p className="max-w-xs break-words text-xs leading-relaxed text-text3 line-clamp-2">
              Details: {errorDetail}
            </p>
          ) : null}
          <p className="max-w-xs break-words text-xs leading-relaxed text-text3 line-clamp-2">
            Reached: {stage}
          </p>
          {fail.retry && (
            <button
              type="button"
              onClick={retry}
              className="rounded-md bg-primary px-4 py-2 text-sm font-bold text-white"
            >
              Try again
            </button>
          )}
          {onShow2D ? (
            <button
              type="button"
              onClick={onShow2D}
              className="rounded-md border border-soft px-4 py-2 text-sm font-semibold text-text2 transition-colors hover:border-text3 hover:text-textDefault"
            >
              View the 2D map
            </button>
          ) : null}
        </div>
      )}
    </div>
  );
}
