"use client";

import { useEffect, useRef, useState } from "react";
import * as maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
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
 */
const OFM_STYLE = "https://tiles.openfreemap.org/styles/liberty";

/** MapLibre v6 has no supported() export — check WebGL directly. */
function webglSupported(): boolean {
  try {
    const canvas = document.createElement("canvas");
    return Boolean(
      canvas.getContext("webgl2") ||
        canvas.getContext("webgl") ||
        canvas.getContext("experimental-webgl"),
    );
  } catch {
    return false;
  }
}

function pinElement(status: string): HTMLDivElement {
  const color = STATUS_PIN_COLOR[status] ?? "#525252";
  const el = document.createElement("div");
  const shadow =
    status === "escalated"
      ? "box-shadow:0 0 0 4px rgba(185,28,28,0.35), 0 1px 4px rgba(0,0,0,0.4);"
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
  const mapRef = useRef<maplibregl.Map | null>(null);
  const markersRef = useRef<maplibregl.Marker[]>([]);
  const fittedRef = useRef(false);
  const loadedRef = useRef(false);
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  const [unsupported, setUnsupported] = useState(false);
  const [mapKey, setMapKey] = useState(0);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    // No WebGL, no 3D map — say so instead of spinning forever.
    if (!webglSupported()) {
      setUnsupported(true);
      return;
    }
    loadedRef.current = false;
    // A stalled style/tiles fetch never fires "load" — the 15s timeout
    // is what stops the skeleton from spinning forever (seen on a real
    // phone: ~2 minutes on "Loading campus map…"). A tile/style error
    // before first load fails the same way.
    const loadTimer = window.setTimeout(() => {
      if (!loadedRef.current) setFailed(true);
    }, 15000);
    const map = new maplibregl.Map({
      container: containerRef.current,
      style: OFM_STYLE,
      center: [CAMPUS_CENTER[1], CAMPUS_CENTER[0]],
      zoom: 16,
      pitch: 60,
      maxPitch: 75,
    });
    map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), "top-right");
    map.on("load", () => {
      loadedRef.current = true;
      window.clearTimeout(loadTimer);
      setLoaded(true);
    });
    const onError = () => {
      if (!loadedRef.current) setFailed(true);
    };
    map.on("error", onError);
    mapRef.current = map;
    return () => {
      window.clearTimeout(loadTimer);
      map.off("error", onError);
      for (const marker of markersRef.current) marker.remove();
      markersRef.current = [];
      map.remove();
      mapRef.current = null;
    };
    // mapKey is the retry signal: bumping it re-creates the map cleanly.
  }, [mapKey]);

  // Rebuild the pins whenever the defects or the landmark toggle change.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !loaded) return;
    for (const marker of markersRef.current) marker.remove();
    markersRef.current = [];
    const placed = spreadDuplicatePins(defects);
    for (const d of placed) {
      const popup = new maplibregl.Popup({ offset: 12, closeButton: true }).setHTML(
        defectPopupHtml(d),
      );
      const marker = new maplibregl.Marker({ element: pinElement(d.status) })
        .setLngLat([d.location_lng, d.location_lat])
        .setPopup(popup)
        .addTo(map);
      markersRef.current.push(marker);
    }
    if (landmarksVisible) {
      for (const landmark of CAMPUS_LANDMARKS) {
        const popup = new maplibregl.Popup({ offset: 12, closeButton: true }).setHTML(
          landmarkPopupHtml(landmark),
        );
        const marker = new maplibregl.Marker({ element: landmarkElement() })
          .setLngLat([landmark.lng, landmark.lat])
          .setPopup(popup)
          .addTo(map);
        markersRef.current.push(marker);
      }
    }
    if (!fittedRef.current && placed.length > 0) {
      fittedRef.current = true;
      const bounds = new maplibregl.LngLatBounds();
      for (const d of placed) bounds.extend([d.location_lng, d.location_lat]);
      map.fitBounds(bounds, { padding: 60, maxZoom: 16, duration: 0 });
    }
  }, [defects, landmarksVisible, loaded]);

  const retry = () => {
    fittedRef.current = false;
    loadedRef.current = false;
    setFailed(false);
    setUnsupported(false);
    setLoaded(false);
    setMapKey((k) => k + 1);
  };

  return (
    <div className="relative h-[420px] w-full sm:h-[520px]">
      <div
        ref={containerRef}
        className="absolute inset-0"
        role="application"
        aria-label="3D campus map of reported defects and landmarks"
      />
      {!loaded && !failed && !unsupported && (
        <div className="absolute inset-0">
          <MapSkeleton />
        </div>
      )}
      {(failed || unsupported) && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-bg2 p-6 text-center">
          <p className="font-bold text-textDefault">
            {unsupported
              ? "3D isn't supported on this device or browser."
              : "The 3D map couldn't load."}
          </p>
          <p className="max-w-xs text-sm text-text2">
            {unsupported
              ? "Your device or browser can't show the 3D view — the 2D map has the same defects pinned."
              : "Check your connection and try again — or view the same defects on the 2D map."}
          </p>
          {!unsupported && (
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
