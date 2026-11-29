"use client";

import { useEffect, useRef } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { CAMPUS_CENTER, CAMPUS_ZOOM, MAP_STATUS_LABEL, STATUS_PIN_COLOR } from "@/lib/mapPins";

export type MapDefect = {
  id: string;
  title: string;
  status: string;
  category: string;
  location_lat: number;
  location_lng: number;
  zoneName: string | null;
};

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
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
 * Imperative Leaflet map (plain Leaflet, no react-leaflet — this keeps the
 * dependency light and avoids the React 19 peer requirement of
 * react-leaflet v5). Loaded via next/dynamic with ssr:false by the /map
 * page, so Leaflet never runs during server rendering.
 */
export default function CampusMap({ defects }: { defects: MapDefect[] }) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerRef = useRef<L.LayerGroup | null>(null);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const map = L.map(containerRef.current, { scrollWheelZoom: true }).setView(CAMPUS_CENTER, CAMPUS_ZOOM);
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution:
        '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    }).addTo(map);
    layerRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;
    return () => {
      map.remove();
      mapRef.current = null;
      layerRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const layer = layerRef.current;
    if (!map || !layer) return;
    layer.clearLayers();
    const points: L.LatLngExpression[] = [];
    for (const d of defects) {
      const marker = L.marker([d.location_lat, d.location_lng], { icon: pinIcon(d.status) });
      const label = MAP_STATUS_LABEL[d.status] ?? d.status;
      marker.bindPopup(
        `<div style="min-width:180px">` +
          `<div style="font-weight:700;font-size:14px;line-height:1.3;margin-bottom:4px">${escapeHtml(d.title)}</div>` +
          `<div style="font-size:12px;color:#525252;margin-bottom:2px">${escapeHtml(label)}${d.zoneName ? ` · ${escapeHtml(d.zoneName)}` : ""}</div>` +
          `<div style="font-size:12px;color:#525252;margin-bottom:8px">${escapeHtml(d.category)} · ${escapeHtml(d.id)}</div>` +
          `<a href="/issues/${encodeURIComponent(d.id)}" style="font-size:13px;font-weight:700;color:#0f766e">View issue →</a>` +
          `</div>`,
      );
      marker.addTo(layer);
      points.push([d.location_lat, d.location_lng]);
    }
    if (points.length > 0) {
      map.fitBounds(L.latLngBounds(points), { padding: [40, 40], maxZoom: 17 });
    } else {
      map.setView(CAMPUS_CENTER, CAMPUS_ZOOM);
    }
  }, [defects]);

  return (
    <div
      ref={containerRef}
      className="h-[420px] w-full sm:h-[520px]"
      role="application"
      aria-label="Campus map of reported defects"
    />
  );
}
