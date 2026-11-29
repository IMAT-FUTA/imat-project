"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { MapPin, Search, SearchX } from "lucide-react";
import { createSupabaseClient } from "@/lib/supabase/client";
import FilterChips from "@/components/list/FilterChips";
import EmptyState from "@/components/ui/EmptyState";
import { Breadcrumbs } from "@/components/layout/Breadcrumbs";
import { publicStatusGroup } from "@/lib/defects";
import { MAP_STATUSES, MAP_STATUS_LABEL, STATUS_PIN_COLOR } from "@/lib/mapPins";
import { CAMPUS_LANDMARKS, zoneAnchor } from "@/lib/landmarks";
import { FUTA_NAVIGATOR_URL } from "@/lib/directions";
import type { MapDefect, MapFocus } from "@/components/map/CampusMap";

const CampusMap = dynamic(() => import("@/components/map/CampusMap"), {
  ssr: false,
  loading: () => (
    <div className="flex h-[420px] w-full items-center justify-center rounded-lg border border-soft bg-bg2 font-mono text-sm text-text3 sm:h-[520px]">
      Loading map…
    </div>
  ),
});

type MapRow = {
  id: string;
  title: string;
  status: string;
  category: string;
  location_lat: number | null;
  location_lng: number | null;
  location_source: "gps" | "map_pick" | null;
  campus_zone_id: string | null;
  campus_zones: { name: string } | null;
};

type ZoneRow = { id: string; name: string };

type SearchResult =
  | { kind: "landmark"; id: string; label: string; detail: string; lat: number; lng: number }
  | { kind: "zone"; id: string; label: string; detail: string; lat: number; lng: number }
  | { kind: "defect"; id: string; label: string; detail: string; lat: number; lng: number };

export default function CampusMapPage() {
  const [defects, setDefects] = useState<MapRow[]>([]);
  const [zones, setZones] = useState<ZoneRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeStatus, setActiveStatus] = useState("all");
  const [filterCategory, setFilterCategory] = useState("all");
  const [landmarksVisible, setLandmarksVisible] = useState(true);
  const [view, setView] = useState<"map" | "3d">("map");
  const [embedFailed, setEmbedFailed] = useState(false);
  const [embedLoaded, setEmbedLoaded] = useState(false);
  const embedLoadedRef = useRef(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [focus, setFocus] = useState<MapFocus | null>(null);
  const searchBoxRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const fetchData = async () => {
      const supabase = createSupabaseClient();
      const [{ data: defectData }, { data: zoneData }] = await Promise.all([
        supabase
          .from("defects")
          .select(
            `
            id,
            title,
            status,
            category,
            location_lat,
            location_lng,
            location_source,
            campus_zone_id,
            campus_zones(name)
          `,
          )
          .order("created_at", { ascending: false }),
        supabase.from("campus_zones").select("id, name").order("name", { ascending: true }),
      ]);
      if (defectData) setDefects(defectData as unknown as MapRow[]);
      if (zoneData) setZones(zoneData as ZoneRow[]);
      setLoading(false);
    };
    fetchData();
  }, []);

  // Close the search dropdown on an outside tap.
  useEffect(() => {
    const onPointerDown = (e: PointerEvent) => {
      if (searchBoxRef.current && !searchBoxRef.current.contains(e.target as Node)) {
        setSearchOpen(false);
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, []);

  // The 3D iframe's onError never fires for a blocked or stalled frame,
  // so a load timeout is the fallback trigger: if the 3D map hasn't
  // reported loaded within 12s of opening the tab, show our own fallback
  // panel instead of leaving the browser's bare blocked message.
  useEffect(() => {
    if (view !== "3d" || embedFailed) return;
    embedLoadedRef.current = false;
    setEmbedLoaded(false);
    const timer = window.setTimeout(() => {
      if (!embedLoadedRef.current) setEmbedFailed(true);
    }, 12000);
    return () => window.clearTimeout(timer);
  }, [view, embedFailed]);

  // Only defects with GPS coordinates can be pinned. The rest stay in the
  // issue tracker and are counted below so the gap is visible, not silent.
  const pinned = useMemo(
    () =>
      defects.filter(
        (d): d is MapRow & { location_lat: number; location_lng: number } =>
          d.location_lat !== null && d.location_lng !== null,
      ),
    [defects],
  );
  const unpinnedCount = defects.length - pinned.length;

  const statusCounts = useMemo(() => {
    const counts: Record<string, number> = { all: pinned.length };
    for (const s of MAP_STATUSES) counts[s === "assessed" ? "under_assessment" : s] = 0;
    for (const d of pinned) {
      const group = publicStatusGroup(d.status);
      if (counts[group] !== undefined) counts[group] += 1;
    }
    return counts;
  }, [pinned]);

  const visible = useMemo(() => {
    const rows = pinned.filter((d) => {
      if (activeStatus !== "all" && publicStatusGroup(d.status) !== activeStatus) return false;
      if (filterCategory !== "all" && d.category !== filterCategory) return false;
      return true;
    });
    return rows.map(
      (d): MapDefect => ({
        id: d.id,
        title: d.title,
        status: d.status,
        category: d.category,
        location_lat: d.location_lat,
        location_lng: d.location_lng,
        location_source: d.location_source,
        zoneName: d.campus_zones?.name ?? null,
      }),
    );
  }, [pinned, activeStatus, filterCategory]);

  const searchResults = useMemo<SearchResult[]>(() => {
    const query = searchQuery.trim().toLowerCase();
    if (query.length < 2) return [];
    const results: SearchResult[] = [];
    for (const landmark of CAMPUS_LANDMARKS) {
      if (
        landmark.name.toLowerCase().includes(query) ||
        landmark.kind.toLowerCase().includes(query) ||
        landmark.zone.toLowerCase().includes(query)
      ) {
        results.push({
          kind: "landmark",
          id: landmark.id,
          label: landmark.name,
          detail: `${landmark.kind} · ${landmark.zone}`,
          lat: landmark.lat,
          lng: landmark.lng,
        });
      }
    }
    for (const zone of zones) {
      if (zone.name.toLowerCase().includes(query)) {
        const anchor = zoneAnchor(zone.name);
        results.push({
          kind: "zone",
          id: zone.id,
          label: zone.name,
          detail: "Campus zone",
          lat: anchor.lat,
          lng: anchor.lng,
        });
      }
    }
    for (const d of pinned) {
      if (d.title.toLowerCase().includes(query) || d.id.toLowerCase().includes(query)) {
        results.push({
          kind: "defect",
          id: d.id,
          label: d.title,
          detail: `${MAP_STATUS_LABEL[d.status] ?? d.status} · ${d.id}`,
          lat: d.location_lat,
          lng: d.location_lng,
        });
      }
    }
    return results.slice(0, 8);
  }, [searchQuery, zones, pinned]);

  const pickResult = (result: SearchResult) => {
    setView("map");
    setSearchOpen(false);
    setSearchQuery(result.label);
    const targetId =
      result.kind === "defect"
        ? `defect:${result.id}`
        : result.kind === "landmark"
          ? `landmark:${result.id}`
          : undefined;
    if (result.kind === "landmark") setLandmarksVisible(true);
    setFocus({
      lat: result.lat,
      lng: result.lng,
      zoom: result.kind === "zone" ? 16 : 18,
      targetId,
      nonce: Date.now(),
    });
  };

  return (
    <div className="mx-auto flex min-h-screen max-w-6xl flex-col px-4 py-12 sm:px-6 sm:py-16">
      <Breadcrumbs className="mb-8" />

      <div className="hero-panel mb-8 p-5 sm:p-7">
        <div className="mb-4 inline-flex items-center gap-2 rounded border border-accent/40 bg-accent/10 px-3 py-1 font-mono text-xs font-black uppercase tracking-[0.16em] text-accent">
          <MapPin size={12} /> Campus Map
        </div>
        <h1 className="mb-4 text-3xl font-black text-textDefault md:text-5xl">Defect Map</h1>
        <p className="max-w-2xl text-sm leading-relaxed text-text2 sm:text-base">
          Reported issues pinned on the FUTA campus. Pins are coloured by status — tap one for
          the issue and directions to it. Teal diamonds are named campus landmarks. Only reports
          with a captured location appear here. Pins for older reports show an approximate zone
          location until a real GPS location is captured for that defect.
        </p>
      </div>

      <div className="mb-6 flex flex-col gap-4">
        <div ref={searchBoxRef} className="relative w-full">
          <div className="relative">
            <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-text3" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setSearchOpen(true);
              }}
              onFocus={() => setSearchOpen(true)}
              onKeyDown={(e) => {
                if (e.key === "Escape") setSearchOpen(false);
                if (e.key === "Enter" && searchResults.length > 0) pickResult(searchResults[0]);
              }}
              placeholder="Search a place, zone or issue — e.g. ETF, Abiola Hall, pothole…"
              aria-label="Search the campus map"
              className="field w-full !pl-10"
            />
          </div>
          {searchOpen && searchQuery.trim().length >= 2 && (
            <div className="absolute z-20 mt-2 w-full overflow-hidden rounded-lg border border-soft bg-surfaceStrong shadow-lg">
              {searchResults.length === 0 ? (
                <p className="px-4 py-3 text-sm text-text2">Nothing on the map matches that yet.</p>
              ) : (
                <ul>
                  {searchResults.map((result) => (
                    <li key={`${result.kind}-${result.id}`}>
                      <button
                        type="button"
                        onClick={() => pickResult(result)}
                        className="flex w-full items-start gap-3 px-4 py-3 text-left transition-colors hover:bg-bg3"
                      >
                        <span className="mt-0.5 rounded border border-soft bg-bg px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wider text-text3">
                          {result.kind === "landmark"
                            ? "Place"
                            : result.kind === "zone"
                              ? "Zone"
                              : "Issue"}
                        </span>
                        <span>
                          <span className="block text-sm font-bold text-textDefault">{result.label}</span>
                          <span className="block text-xs text-text3">{result.detail}</span>
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="flex rounded-lg border border-soft bg-surfaceStrong p-1" role="tablist" aria-label="Map view">
            <button
              type="button"
              role="tab"
              aria-selected={view === "map"}
              onClick={() => setView("map")}
              className={`rounded-md px-4 py-2 text-sm font-bold transition-colors ${
                view === "map" ? "bg-primary text-white" : "text-text2 hover:text-textDefault"
              }`}
            >
              Map
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={view === "3d"}
              onClick={() => setView("3d")}
              className={`rounded-md px-4 py-2 text-sm font-bold transition-colors ${
                view === "3d" ? "bg-primary text-white" : "text-text2 hover:text-textDefault"
              }`}
            >
              3D view
            </button>
          </div>
          <label className="inline-flex cursor-pointer items-center gap-2 text-sm font-semibold text-textDefault">
            <input
              type="checkbox"
              checked={landmarksVisible}
              onChange={(e) => setLandmarksVisible(e.target.checked)}
              className="h-4 w-4 accent-[#0f766e]"
            />
            Show landmarks
          </label>
        </div>
      </div>

      <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <FilterChips
          chips={[
            { id: "all", label: "All", count: statusCounts.all },
            { id: "reported", label: "Reported", count: statusCounts.reported },
            { id: "under_assessment", label: "Under Assessment", count: statusCounts.under_assessment },
            { id: "escalated", label: "Escalated", count: statusCounts.escalated },
            { id: "acknowledged_by_works", label: "Works Notified", count: statusCounts.acknowledged_by_works },
            { id: "resolved", label: "Resolved", count: statusCounts.resolved },
          ]}
          activeId={activeStatus}
          onChange={setActiveStatus}
          ariaLabel="Filter map pins by status"
        />
        <select
          value={filterCategory}
          onChange={(e) => setFilterCategory(e.target.value)}
          aria-label="Filter by category"
          className="rounded-lg border border-soft bg-surfaceStrong px-4 py-2 text-sm text-textDefault focus:border-primary focus:outline-none"
        >
          <option value="all">All categories</option>
          <option value="drainage">Drainage</option>
          <option value="road">Roads</option>
          <option value="walkway">Walkways</option>
          <option value="structure">Structures</option>
          <option value="other">Other</option>
        </select>
      </div>

      {view === "map" ? (
        <div className="overflow-hidden rounded-lg border border-soft">
          {loading ? (
            <div className="flex h-[420px] w-full items-center justify-center bg-bg2 font-mono text-sm text-text3 sm:h-[520px]">
              Loading map…
            </div>
          ) : (
            <CampusMap defects={visible} landmarksVisible={landmarksVisible} focus={focus} />
          )}
        </div>
      ) : (
        <div>
          <div className="overflow-hidden rounded-lg border border-soft">
            {embedFailed ? (
              <div className="flex h-[420px] w-full flex-col items-center justify-center gap-3 bg-bg2 p-6 text-center sm:h-[520px]">
                <p className="font-bold text-textDefault">The 3D map didn&apos;t load here.</p>
                <p className="max-w-md text-sm text-text2">
                  Open it in a new tab instead — it shows the whole campus in 3D, with every
                  building named and turn-by-turn directions.
                </p>
                <a
                  href={FUTA_NAVIGATOR_URL}
                  target="_blank"
                  rel="noreferrer"
                  className="rounded-md bg-primary px-4 py-2 text-sm font-bold text-white"
                >
                  Open FUTA Navigator →
                </a>
                <button
                  type="button"
                  onClick={() => setEmbedFailed(false)}
                  className="rounded-md border border-soft px-4 py-2 text-sm font-semibold text-text2 transition-colors hover:border-text3 hover:text-textDefault"
                >
                  Try again
                </button>
              </div>
            ) : (
              <div className="relative h-[420px] w-full sm:h-[520px]">
                <iframe
                  src={FUTA_NAVIGATOR_URL}
                  title="FUTA Navigator — 3D campus map"
                  allow="geolocation"
                  loading="lazy"
                  onLoad={() => {
                    embedLoadedRef.current = true;
                    setEmbedLoaded(true);
                  }}
                  onError={() => setEmbedFailed(true)}
                  className="absolute inset-0 h-full w-full"
                />
                {!embedLoaded && (
                  <div className="absolute inset-0 flex items-center justify-center bg-bg2 font-mono text-sm text-text3">
                    Loading 3D map…
                  </div>
                )}
              </div>
            )}
          </div>
          <p className="mt-3 text-xs leading-relaxed text-text3">
            3D map by AgbejoyeEzekiel · Map data © OpenStreetMap contributors.{" "}
            <a href={FUTA_NAVIGATOR_URL} target="_blank" rel="noreferrer" className="font-semibold text-primary hover:underline">
              Open FUTA Navigator in a new tab →
            </a>
          </p>
        </div>
      )}

      <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-text2">
          Showing <strong className="text-textDefault">{visible.length}</strong> of{" "}
          <strong className="text-textDefault">{pinned.length}</strong> located defects
          {unpinnedCount > 0 && (
            <>
              {" · "}
              <strong className="text-textDefault">{unpinnedCount}</strong> reported without a map
              location
            </>
          )}
          .
        </p>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          {MAP_STATUSES.map((s) => (
            <span key={s} className="inline-flex items-center gap-1.5 text-xs text-text2">
              <span
                className="inline-block h-3 w-3 rounded-full border border-white"
                style={{ background: STATUS_PIN_COLOR[s], boxShadow: "0 0 0 1px rgba(0,0,0,0.15)" }}
              />
              {MAP_STATUS_LABEL[s]}
              {s === "escalated" ? " (ringed)" : ""}
            </span>
          ))}
          <span className="inline-flex items-center gap-1.5 text-xs text-text2">
            <span
              className="inline-block h-3 w-3 rotate-45 rounded-[3px] border border-white bg-[#0f766e]"
              style={{ boxShadow: "0 0 0 1px rgba(0,0,0,0.15)" }}
            />
            Landmark
          </span>
        </div>
      </div>
      <p className="mt-2 text-xs text-text3">
        GPS pins mark the exact spot the reporter stood on; hand-placed pins are approximate.
      </p>

      {!loading && pinned.length === 0 && (
        <div className="mt-6">
          <EmptyState
            icon={SearchX}
            title="No defects on the map yet"
            body="No reported defect has a GPS location captured yet, so there is nothing to pin. New reports that capture a location appear here automatically."
            action={
              <span className="flex flex-wrap gap-4">
                <Link href="/issues" className="text-sm font-semibold text-primary hover:underline">
                  Browse all {defects.length} issues
                </Link>
                <Link href="/report" className="text-sm font-semibold text-primary hover:underline">
                  Report an issue with your location
                </Link>
              </span>
            }
          />
        </div>
      )}
    </div>
  );
}
