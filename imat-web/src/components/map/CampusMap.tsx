"use client";

import { useEffect, useRef } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { CAMPUS_CENTER, CAMPUS_ZOOM, MAP_STATUS_LABEL, STATUS_PIN_COLOR, spreadDuplicatePins } from "@/lib/mapPins";
import { CAMPUS_LANDMARKS, locationSourceLabel } from "@/lib/landmarks";
import { getStoredDirectionsChoice, requestDirections } from "@/lib/directions";

export type MapDefect = {
  id: string;
  title: string;
  status: string;
  category: string;
  location_lat: number;
  location_lng: number;
  location_source: "gps" | "map_pick" | null;
  zoneName: string | null;
};

export type MapFocus = {
  lat: number;
  lng: number;
  zoom?: number;
  /** Marker to open after flying: `defect:<id>` or `landmark:<id>`. */
  targetId?: string;
  /** Bumped by the parent on every search pick so the same spot can be re-focused. */
  nonce: number;
};

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Popup buttons can't be React components (Leaflet popups are raw HTML),
 * so they carry data attributes and a delegated click handler on the map
 * container fires the same directions modal as every other trigger.
 * A stored choice also gets its small "change" link right there.
 */
function directionsButtons(lat: number, lng: number, label: string): string {
  const stored = getStoredDirectionsChoice();
  const attrs = `data-lat="${lat}" data-lng="${lng}" data-label="${escapeHtml(label)}"`;
  const main =
    `<button type="button" data-directions ${attrs} style="font-size:13px;font-weight:700;color:#0f766e;background:none;border:none;padding:0;cursor:pointer">Get directions →</button>`;
  const change = stored
    ? `<button type="button" data-directions-change ${attrs} style="font-size:11px;font-weight:600;color:#737373;background:none;border:none;padding:0;cursor:pointer;text-decoration:underline">change</button>`
    : "";
  return main + change;
}

function pinIcon(status: string): L.DivIcon {
  const color = STATUS_PIN_COLOR[status] ?? "#525252";
  // Escalated shares the danger red with Reported in the site's badge
  // system, so it gets a halo ring to stay distinguishable on the map.
  const shadow =
    status === "escalated"
      ? "box-shadow:0 0 0 4px rgba(185,28,28,0.35), 0 1px 4px rgba(0,0,0,0.4);"
      : "box-shadow:0 1px 4px rgba(0,0,0,0.4);";
  return L.divIcon({
    className: "imat-map-pin",
    html: `<span style="display:block;width:20px;height:20px;border-radius:9999px;background:${color};border:2px solid #ffffff;${shadow}"></span>`,
    iconSize: [20, 20],
    iconAnchor: [10, 10],
    popupAnchor: [0, -10],
  });
}

/**
 * Landmarks are teal diamonds, deliberately unlike the round defect pins,
 * so a glance tells a place apart from a reported issue.
 */
function landmarkIcon(): L.DivIcon {
  return L.divIcon({
    className: "imat-map-landmark",
    html: `<span style="display:flex;align-items:center;justify-content:center;width:20px;height:20px;background:#0f766e;border:2px solid #ffffff;box-shadow:0 1px 4px rgba(0,0,0,0.4);transform:rotate(45deg);border-radius:4px;"><span style="display:block;width:6px;height:6px;background:#ffffff;border-radius:9999px;"></span></span>`,
    iconSize: [20, 20],
    iconAnchor: [10, 10],
    popupAnchor: [0, -10],
  });
}

/**
 * Imperative Leaflet map (plain Leaflet, no react-leaflet — this keeps the
 * dependency light and avoids the React 19 peer requirement of
 * react-leaflet v5). Loaded via next/dynamic with ssr:false by the /map
 * page, so Leaflet never runs during server rendering.
 */
export default function CampusMap({
  defects,
  landmarksVisible,
  focus,
}: {
  defects: MapDefect[];
  landmarksVisible: boolean;
  focus: MapFocus | null;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const defectLayerRef = useRef<L.LayerGroup | null>(null);
  const landmarkLayerRef = useRef<L.LayerGroup | null>(null);
  const defectMarkersRef = useRef<Map<string, L.Marker>>(new Map());
  const landmarkMarkersRef = useRef<Map<string, L.Marker>>(new Map());

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const map = L.map(containerRef.current, { scrollWheelZoom: true }).setView(CAMPUS_CENTER, CAMPUS_ZOOM);
    // Landmarks live in their own pane BELOW the marker pane (z 600), so
    // teal diamonds can never cover the defect pins that share their spot.
    // That was the first-paint bug: diamonds are added after the pins, so
    // on first load they sat on top and the map read as all green/teal;
    // a filter tap re-created the pins last (on top) and the real colours
    // appeared. With this pane the pins are always above the diamonds,
    // whatever order the effects run in.
    map.createPane("imat-landmarks");
    const landmarkPane = map.getPane("imat-landmarks");
    if (landmarkPane) landmarkPane.style.zIndex = "590";
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution:
        '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    }).addTo(map);
    defectLayerRef.current = L.layerGroup().addTo(map);
    landmarkLayerRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;
    // Delegated clicks for the "Get directions" buttons inside popups
    // (raw HTML, so they dispatch the same modal event as React triggers).
    const onPopupClick = (event: MouseEvent) => {
      const target = (event.target as HTMLElement | null)?.closest?.(
        "[data-directions],[data-directions-change]",
      ) as HTMLElement | null;
      if (!target) return;
      const lat = Number(target.dataset.lat);
      const lng = Number(target.dataset.lng);
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
      requestDirections({
        lat,
        lng,
        label: target.dataset.label || undefined,
        forceModal: target.hasAttribute("data-directions-change"),
      });
    };
    const container = containerRef.current;
    container.addEventListener("click", onPopupClick);
    return () => {
      container.removeEventListener("click", onPopupClick);
      map.remove();
      mapRef.current = null;
      defectLayerRef.current = null;
      landmarkLayerRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const layer = defectLayerRef.current;
    if (!map || !layer) return;
    layer.clearLayers();
    defectMarkersRef.current.clear();
    const points: L.LatLngExpression[] = [];
    // Exact-duplicate coordinates stack, hiding all but one pin (and its
    // colour) — spread them onto a tiny ring so every pin is visible.
    const placed = spreadDuplicatePins(defects);
    for (const d of placed) {
      const marker = L.marker([d.location_lat, d.location_lng], { icon: pinIcon(d.status) });
      const label = MAP_STATUS_LABEL[d.status] ?? d.status;
      marker.bindPopup(
        `<div style="min-width:200px">` +
          `<div style="font-weight:700;font-size:14px;line-height:1.3;margin-bottom:4px">${escapeHtml(d.title)}</div>` +
          `<div style="font-size:12px;color:#525252;margin-bottom:2px">${escapeHtml(label)}${d.zoneName ? ` · ${escapeHtml(d.zoneName)}` : ""}</div>` +
          `<div style="font-size:12px;color:#525252;margin-bottom:2px">${escapeHtml(d.category)} · ${escapeHtml(d.id)}</div>` +
          `<div style="font-size:12px;color:#525252;margin-bottom:8px">${escapeHtml(locationSourceLabel(d.location_source))}</div>` +
          `<div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center">` +
          `<a href="/issues/${encodeURIComponent(d.id)}" style="font-size:13px;font-weight:700;color:#0f766e">View issue →</a>` +
          directionsButtons(d.location_lat, d.location_lng, d.title) +
          `</div>` +
          `</div>`,
      );
      marker.addTo(layer);
      defectMarkersRef.current.set(d.id, marker);
      points.push([d.location_lat, d.location_lng]);
    }
    if (points.length > 0) {
      // Wider padding and a lower max zoom than the old 17 so the pins
      // and landmark diamonds don't all pile on top of each other at
      // first load, especially on phones.
      map.fitBounds(L.latLngBounds(points), { padding: [60, 60], maxZoom: 16 });
    } else {
      map.setView(CAMPUS_CENTER, CAMPUS_ZOOM);
    }
  }, [defects]);

  useEffect(() => {
    const map = mapRef.current;
    const layer = landmarkLayerRef.current;
    if (!map || !layer) return;
    layer.clearLayers();
    landmarkMarkersRef.current.clear();
    if (!landmarksVisible) return;
    for (const landmark of CAMPUS_LANDMARKS) {
      const marker = L.marker([landmark.lat, landmark.lng], {
        icon: landmarkIcon(),
        pane: "imat-landmarks",
      });
      marker.bindPopup(
        `<div style="min-width:200px">` +
          `<div style="font-weight:700;font-size:14px;line-height:1.3;margin-bottom:4px">${escapeHtml(landmark.name)}</div>` +
          `<div style="font-size:12px;color:#525252;margin-bottom:2px">${escapeHtml(landmark.kind)} · ${escapeHtml(landmark.zone)}</div>` +
          `<div style="font-size:12px;color:#525252;margin-bottom:8px">${escapeHtml(landmark.blurb)}</div>` +
          `<div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center">` +
          directionsButtons(landmark.lat, landmark.lng, landmark.name) +
          `<a href="/report?lat=${landmark.lat}&lng=${landmark.lng}&landmark=${encodeURIComponent(landmark.name)}" style="font-size:13px;font-weight:700;color:#0f766e">Report an issue here →</a>` +
          `</div>` +
          `</div>`,
      );
      marker.addTo(layer);
      landmarkMarkersRef.current.set(landmark.id, marker);
    }
  }, [landmarksVisible]);

  // Search picks: fly to the spot and open the matching pin's popup.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !focus) return;
    map.flyTo([focus.lat, focus.lng], focus.zoom ?? 18, { duration: 0.8 });
    if (focus.targetId) {
      const [kind, id] = focus.targetId.split(":");
      const marker =
        kind === "defect" ? defectMarkersRef.current.get(id) : landmarkMarkersRef.current.get(id);
      if (marker) {
        window.setTimeout(() => marker.openPopup(), 850);
      }
    }
  }, [focus]);

  return (
    <div
      ref={containerRef}
      className="h-[420px] w-full sm:h-[520px]"
      role="application"
      aria-label="Campus map of reported defects and landmarks"
    />
  );
}
