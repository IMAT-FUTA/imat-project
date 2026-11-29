"use client";

import { useEffect, useRef, useState } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { Crosshair, MapPin } from "lucide-react";
import { toast } from "react-hot-toast";
import { CAMPUS_CENTER } from "@/lib/mapPins";
import { CAMPUS_LANDMARKS, nearestLandmark } from "@/lib/landmarks";

export type LocationSource = "gps" | "map_pick";

export type PickedLocation = {
  lat: number;
  lng: number;
  source: LocationSource;
};

type LocationPickerProps = {
  value: PickedLocation | null;
  onChange: (value: PickedLocation | null) => void;
  /** Called with a human-readable location line ("Near X, <zone>") whenever a pin is placed. */
  onLocationText?: (text: string) => void;
  /** Name of the zone the reporter picked, so the location line can name it. */
  zoneName?: string | null;
};

function pinIcon(): L.DivIcon {
  return L.divIcon({
    className: "imat-location-picker-pin",
    html: `<span style="display:block;width:22px;height:22px;border-radius:9999px 9999px 9999px 0;transform:rotate(-45deg);background:#0f766e;border:2px solid #ffffff;box-shadow:0 1px 4px rgba(0,0,0,0.4);"></span>`,
    iconSize: [22, 22],
    iconAnchor: [11, 22],
  });
}

/**
 * "Are you at the defect right now?" picker.
 *
 * Yes → the reporter's device GPS drops the pin (source "gps", exact).
 * No → the reporter taps the map or picks the nearest landmark (source
 * "map_pick", approximate). Dragging a GPS pin moves it by hand, so it
 * becomes "map_pick". Location is read ONLY when the reporter taps
 * "Use my current location", and only for this report.
 *
 * Loaded with next/dynamic ssr:false by its parents — Leaflet needs the
 * browser.
 */
export default function LocationPicker({ value, onChange, onLocationText, zoneName }: LocationPickerProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markerRef = useRef<L.Marker | null>(null);
  const [atSpot, setAtSpot] = useState<"yes" | "no" | null>(null);
  const [locating, setLocating] = useState(false);
  const [landmarkId, setLandmarkId] = useState("");

  const describe = (loc: PickedLocation) => {
    const { landmark, metres } = nearestLandmark(loc.lat, loc.lng);
    const zonePart = zoneName ? `, ${zoneName}` : "";
    return `Near ${landmark.name}${zonePart} (about ${metres} m from ${landmark.name}).`;
  };

  const placePin = (loc: PickedLocation) => {
    const map = mapRef.current;
    if (!map) return;
    if (!markerRef.current) {
      const marker = L.marker([loc.lat, loc.lng], { icon: pinIcon(), draggable: true });
      marker.on("dragend", () => {
        const pos = marker.getLatLng();
        // A dragged pin is a hand-placed pin, even if it started as GPS.
        onChange({ lat: pos.lat, lng: pos.lng, source: "map_pick" });
      });
      marker.addTo(map);
      markerRef.current = marker;
    } else {
      markerRef.current.setLatLng([loc.lat, loc.lng]);
    }
    map.flyTo([loc.lat, loc.lng], Math.max(map.getZoom(), 17), { duration: 0.6 });
  };

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const map = L.map(containerRef.current, { scrollWheelZoom: true }).setView(CAMPUS_CENTER, 16);
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    }).addTo(map);
    map.on("click", (e: L.LeafletMouseEvent) => {
      setAtSpot((prev) => prev ?? "no");
      onChange({ lat: e.latlng.lat, lng: e.latlng.lng, source: "map_pick" });
    });
    mapRef.current = map;
    return () => {
      map.remove();
      mapRef.current = null;
      markerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Keep the marker in sync with the value (GPS capture, landmark pick,
  // clear). Runs after every value change.
  useEffect(() => {
    if (!value) {
      if (markerRef.current) {
        markerRef.current.remove();
        markerRef.current = null;
      }
      return;
    }
    placePin(value);
    if (onLocationText) onLocationText(describe(value));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value?.lat, value?.lng, value?.source]);

  const useCurrentLocation = () => {
    if (!("geolocation" in navigator)) {
      toast.error("Your browser can't share its location — tap the map to drop a pin instead.");
      setAtSpot("no");
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setLocating(false);
        onChange({
          lat: position.coords.latitude,
          lng: position.coords.longitude,
          source: "gps",
        });
        toast.success("Your exact location is pinned.");
      },
      () => {
        setLocating(false);
        toast.error("Couldn't get your location — tap the map to drop a pin instead.");
        setAtSpot("no");
      },
      { enableHighAccuracy: true, timeout: 15000 },
    );
  };

  const pickLandmark = (id: string) => {
    setLandmarkId(id);
    const landmark = CAMPUS_LANDMARKS.find((l) => l.id === id);
    if (!landmark) return;
    onChange({ lat: landmark.lat, lng: landmark.lng, source: "map_pick" });
  };

  const clear = () => {
    setAtSpot(null);
    setLandmarkId("");
    onChange(null);
  };

  const nearest = value ? nearestLandmark(value.lat, value.lng) : null;

  return (
    <div className="space-y-3">
      <div>
        <p className="mb-2 block text-sm font-black text-textDefault">Are you at the defect right now?</p>
        <div className="flex flex-wrap gap-2" role="group" aria-label="Are you at the defect right now?">
          <button
            type="button"
            onClick={() => setAtSpot("yes")}
            aria-pressed={atSpot === "yes"}
            className={`rounded-lg border px-4 py-2 text-sm font-bold transition-colors ${
              atSpot === "yes"
                ? "border-primary bg-primary/10 text-primary"
                : "border-borderDark bg-surfaceStrong text-text2 hover:border-primary"
            }`}
          >
            Yes, I&apos;m here
          </button>
          <button
            type="button"
            onClick={() => setAtSpot("no")}
            aria-pressed={atSpot === "no"}
            className={`rounded-lg border px-4 py-2 text-sm font-bold transition-colors ${
              atSpot === "no"
                ? "border-primary bg-primary/10 text-primary"
                : "border-borderDark bg-surfaceStrong text-text2 hover:border-primary"
            }`}
          >
            No, I&apos;m reporting from elsewhere
          </button>
        </div>
      </div>

      {atSpot === "yes" && (
        <button
          type="button"
          onClick={useCurrentLocation}
          disabled={locating}
          className="flex w-full items-center justify-center gap-2 rounded-md border border-primary/25 bg-primary/10 p-3 font-bold text-primary transition-colors hover:bg-primary/15 disabled:cursor-not-allowed disabled:opacity-70"
        >
          <Crosshair size={16} />
          {locating
            ? "Finding your location…"
            : value?.source === "gps"
              ? `Your location: ${value.lat.toFixed(5)}, ${value.lng.toFixed(5)} — tap to re-capture`
              : "Use my current location"}
        </button>
      )}

      {atSpot === "no" && (
        <div>
          <label htmlFor="location-landmark" className="mb-2 block text-sm font-black text-textDefault">
            Nearest landmark <span className="font-normal text-text3">(optional — drops the pin there)</span>
          </label>
          <select
            id="location-landmark"
            value={landmarkId}
            onChange={(e) => pickLandmark(e.target.value)}
            className="field"
          >
            <option value="">Pick the nearest landmark…</option>
            {CAMPUS_LANDMARKS.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name} — {l.kind}
              </option>
            ))}
          </select>
          <p className="mt-1.5 text-xs text-text3">
            Or tap anywhere on the map below to drop the pin where you think the defect is.
          </p>
        </div>
      )}

      <div
        ref={containerRef}
        className="h-[300px] w-full overflow-hidden rounded-lg border border-soft sm:h-[360px]"
        role="application"
        aria-label="Pick the defect location on the campus map"
      />

      {value && (
        <div className="rounded-lg border border-soft bg-bg2 p-3 text-sm">
          <p className="flex items-start gap-2 font-semibold text-textDefault">
            <MapPin size={16} className="mt-0.5 shrink-0 text-primary" />
            <span>
              {value.source === "gps" ? "Exact location (GPS)" : "Approximate location"} —{" "}
              {value.lat.toFixed(5)}, {value.lng.toFixed(5)}
              {nearest && nearest.metres < 5000 && (
                <>
                  <br />
                  <span className="font-normal text-text2">
                    Near {nearest.landmark.name}
                    {nearest.metres > 5 ? ` (about ${nearest.metres} m away)` : ""}
                    {zoneName ? `, ${zoneName}` : ""}. Drag the pin if it&apos;s off.
                  </span>
                </>
              )}
            </span>
          </p>
          <button
            type="button"
            onClick={clear}
            className="mt-2 text-sm font-semibold text-text3 transition-colors hover:text-danger"
          >
            Clear location
          </button>
        </div>
      )}
      {!value && (
        <p className="text-xs text-text3">
          Your location is read only when you tap “Use my current location”, and only for this
          report. A GPS pin is exact; a hand-placed pin is marked approximate on the map.
        </p>
      )}
    </div>
  );
}
