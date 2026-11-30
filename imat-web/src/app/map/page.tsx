"use client";

import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { MapPin, Search, SearchX } from "lucide-react";
import { createSupabaseClient } from "@/lib/supabase/client";
import FilterChips from "@/components/list/FilterChips";
import EmptyState from "@/components/ui/EmptyState";
import { Breadcrumbs } from "@/components/layout/Breadcrumbs";
import { publicStatusGroup, PUBLIC_DEFECTS_FEED_PATH } from "@/lib/defects";
import { FEED_POLL_MS, mergeRowsById } from "@/lib/feedPoll";
import { MAP_STATUSES, MAP_STATUS_LABEL, STATUS_PIN_COLOR } from "@/lib/mapPins";
import { CAMPUS_LANDMARKS, zoneAnchor } from "@/lib/landmarks";
import MapSkeleton from "@/components/map/MapSkeleton";
import { useListUrlState } from "@/lib/useListUrlState";
import type { MapDefect, MapFocus } from "@/components/map/CampusMap";

const CampusMap = dynamic(() => import("@/components/map/CampusMap"), {
  ssr: false,
  loading: () => (
    <div className="h-[420px] w-full sm:h-[520px]">
      <MapSkeleton />
    </div>
  ),
});

const Campus3DMap = dynamic(() => import("@/components/map/Campus3DMap"), {
  ssr: false,
  loading: () => (
    <div className="h-[420px] w-full sm:h-[520px]">
      <MapSkeleton />
    </div>
  ),
});

// The map needs every pinned defect, so it walks the feed at the max
// page size; the loop stops at 1,000 rows as a safety cap.
const MAP_FEED_PAGE_SIZE = 100;
const MAP_FEED_MAX_ROWS = 1000;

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
  return (
    <Suspense fallback={<div className="p-12 text-center text-text3 font-mono">Loading campus map...</div>}>
      <CampusMapContent />
    </Suspense>
  );
}

function CampusMapContent() {
  const [defects, setDefects] = useState<MapRow[]>([]);
  const [zones, setZones] = useState<ZoneRow[]>([]);
  const [loading, setLoading] = useState(true);
  // Ref mirrors for the background poll (below): the poll runs on a
  // timer, so it reads current state through refs instead of closing
  // over a stale render.
  const defectsRef = useRef<MapRow[]>([]);
  useEffect(() => {
    defectsRef.current = defects;
  }, [defects]);
  const zonesRef = useRef<ZoneRow[]>([]);
  useEffect(() => {
    zonesRef.current = zones;
  }, [zones]);
  const pollingRef = useRef(false);
  // Status + category + view + landmarks live in the URL (?status=&category=&view=&landmarks=)
  // so Back, refresh, and a shared link restore the map. The search box is a
  // fly-to action, not a filter, so it stays out of the URL. ?defect= is a
  // one-shot deep link (retention audit TOP 5 #4): it flies to that
  // defect's pin and opens its popup. ?place=<landmark-id> does the same
  // for a named place (linked from /search landmark results).
  const [urlFilters, updateUrlFilters] = useListUrlState(
    { status: "all", category: "all", view: "map", landmarks: "1", defect: "", place: "" },
    {
      allowed: {
        status: ["all", "reported", "under_assessment", "escalated", "acknowledged_by_works", "resolved"],
        category: ["all", "drainage", "road", "walkway", "structure", "other"],
        view: ["map", "3d"],
        landmarks: ["0", "1"],
      },
    },
  );
  const activeStatus = urlFilters.status;
  const setActiveStatus = (value: string) => updateUrlFilters({ status: value });
  const filterCategory = urlFilters.category;
  const setFilterCategory = (value: string) => updateUrlFilters({ category: value });
  const view = urlFilters.view as "map" | "3d";
  const setView = (value: "map" | "3d") => updateUrlFilters({ view: value });
  const landmarksVisible = urlFilters.landmarks === "1";
  const setLandmarksVisible = (value: boolean) => updateUrlFilters({ landmarks: value ? "1" : "0" });
  const deepLinkDefect = urlFilters.defect.trim().toUpperCase();
  const deepLinkAppliedRef = useRef<string | null>(null);
  const deepLinkPlace = urlFilters.place.trim().toLowerCase();
  const deepLinkPlaceAppliedRef = useRef<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [focus, setFocus] = useState<MapFocus | null>(null);
  const searchBoxRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    // The map needs every pinned defect, so it walks the cached public
    // feed (max 100 per page) until the total is loaded — with 9 defects
    // today that is a single request. If the feed ever fails, fall back
    // to the old direct queries rather than showing an empty map.
    const fetchData = async () => {
      try {
        const all: MapRow[] = [];
        let offset = 0;
        let total = Number.POSITIVE_INFINITY;
        let zonesFromFeed: ZoneRow[] = [];
        while (offset < total && offset < MAP_FEED_MAX_ROWS) {
          const res = await fetch(
            `${PUBLIC_DEFECTS_FEED_PATH}?limit=${MAP_FEED_PAGE_SIZE}&offset=${offset}`,
          );
          if (!res.ok) throw new Error("Feed unavailable.");
          const page = (await res.json()) as {
            defects?: MapRow[];
            zones?: ZoneRow[];
            total?: number;
          };
          const rows = page.defects ?? [];
          if (rows.length === 0) break;
          all.push(...rows);
          if (offset === 0) zonesFromFeed = page.zones ?? [];
          total = page.total ?? rows.length;
          offset += rows.length;
        }
        setDefects(all);
        setZones(zonesFromFeed);
      } catch {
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
      }
      setLoading(false);
    };
    fetchData();
  }, []);

  // Silent background refresh — same deal as the tracker (see
  // src/lib/feedPoll.ts): every 30s the map re-fetches the cached feed
  // and updates pins + the "Issues in view" list in place when the data
  // changed. Visible-tab only, pause when hidden, refresh once on
  // return. State only changes when the payload actually changed, so
  // there is no flicker; filters, search, view and scroll are untouched
  // (the deep-link effects are guarded by their applied refs).
  useEffect(() => {
    if (loading) return;
    const refresh = async () => {
      if (pollingRef.current || document.visibilityState !== "visible") return;
      const loaded = defectsRef.current.length;
      if (loaded === 0) return;
      pollingRef.current = true;
      try {
        const fresh: MapRow[] = [];
        let freshZones: ZoneRow[] | null = null;
        let offset = 0;
        while (offset < loaded && offset < MAP_FEED_MAX_ROWS) {
          const res = await fetch(
            `${PUBLIC_DEFECTS_FEED_PATH}?limit=${MAP_FEED_PAGE_SIZE}&offset=${offset}`,
          );
          if (!res.ok) return;
          const page = (await res.json()) as {
            defects?: MapRow[];
            zones?: ZoneRow[];
          };
          const rows = page.defects ?? [];
          if (rows.length === 0) break;
          fresh.push(...rows);
          if (offset === 0) freshZones = page.zones ?? null;
          offset += rows.length;
        }
        const merged = mergeRowsById(defectsRef.current, fresh);
        if (merged !== defectsRef.current) setDefects(merged);
        if (freshZones && JSON.stringify(freshZones) !== JSON.stringify(zonesRef.current)) {
          setZones(freshZones);
        }
      } catch {
        // A failed background refresh is silent — the loaded pins stay
        // and the next tick retries.
      } finally {
        pollingRef.current = false;
      }
    };
    const onVisibility = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    document.addEventListener("visibilitychange", onVisibility);
    const timer = window.setInterval(() => {
      void refresh();
    }, FEED_POLL_MS);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [loading]);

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
      // A ?defect= deep link always shows its pin, even when the current
      // status/category filters would hide it — the link is the point.
      if (deepLinkDefect && d.id === deepLinkDefect) return true;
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
  }, [pinned, activeStatus, filterCategory, deepLinkDefect]);

  // ?defect=DEF-X deep link: once the pins are loaded, fly to that
  // defect and open its popup (same focus mechanism as the map search).
  // Runs once per defect id; the pin is forced visible above.
  useEffect(() => {
    if (loading || !deepLinkDefect) return;
    if (deepLinkAppliedRef.current === deepLinkDefect) return;
    const target = pinned.find((d) => d.id === deepLinkDefect);
    if (!target) return;
    deepLinkAppliedRef.current = deepLinkDefect;
    updateUrlFilters({ view: "map" });
    setFocus({
      lat: target.location_lat,
      lng: target.location_lng,
      zoom: 18,
      targetId: `defect:${target.id}`,
      nonce: Date.now(),
    });
    // updateUrlFilters is the URL-state setter from useListUrlState; its
    // identity changes per render, but this effect is guarded by
    // deepLinkAppliedRef, so re-runs are no-ops.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, deepLinkDefect, pinned]);

  // ?place=<landmark-id> deep link (from /search landmark results):
  // fly to the named place and open its popup. Runs once per place id.
  useEffect(() => {
    if (loading || !deepLinkPlace) return;
    if (deepLinkPlaceAppliedRef.current === deepLinkPlace) return;
    const landmark = CAMPUS_LANDMARKS.find((l) => l.id === deepLinkPlace);
    if (!landmark) return;
    deepLinkPlaceAppliedRef.current = deepLinkPlace;
    updateUrlFilters({ view: "map", landmarks: "1" });
    setFocus({
      lat: landmark.lat,
      lng: landmark.lng,
      zoom: 18,
      targetId: `landmark:${landmark.id}`,
      nonce: Date.now(),
    });
    // Guarded by deepLinkPlaceAppliedRef, so re-runs are no-ops.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, deepLinkPlace]);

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
          {/* The only /report link used to be inside the zero-pins empty
              state, so it vanished exactly when the map was useful. */}
          <Link href="/report" className="btn-accent btn-sm ml-auto">
            Report an issue
          </Link>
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
            <div className="h-[420px] w-full sm:h-[520px]">
              <MapSkeleton />
            </div>
          ) : (
            <CampusMap defects={visible} landmarksVisible={landmarksVisible} focus={focus} />
          )}
        </div>
      ) : (
        <div>
          <div className="overflow-hidden rounded-lg border border-soft">
            <Campus3DMap
              defects={visible}
              landmarksVisible={landmarksVisible}
              onShow2D={() => setView("map")}
            />
          </div>
          <p className="mt-3 text-xs leading-relaxed text-text3">
            3D map (MapLibre v5) · Map data © OpenStreetMap contributors · © OpenMapTiles · Tiles by
            OpenFreeMap. The same reported defects as the 2D map, pinpointed on the campus in
            3D.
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

      {/* "Issues in view" — on a phone the pins are the only list, and
          there is nothing to browse or tap. This mirrors the filtered
          pins as links, so the map is usable without pin-hunting. */}
      {!loading && visible.length > 0 && (
        <section aria-label="Issues in view" className="mt-6">
          <h2 className="mb-3 text-xs font-mono uppercase tracking-wider text-text3">
            Issues in view ({visible.length})
          </h2>
          {/* Capped to ~5 rows: the list scrolls inside itself instead of
              pushing the page down as new issues are reported. Rows are
              ~45px (single-line) to ~65px (two-line on phones) with 8px
              gaps, so 300px shows five rows with a peek of the next one
              as the scroll cue. The <ul> node persists across the silent
              30s refreshes, so its scrollTop is preserved. */}
          <ul className="max-h-[300px] space-y-2 overflow-y-auto pr-1 scrollbar-thin">
            {visible.map((d) => (
              <li key={d.id}>
                <Link
                  href={`/issues/${d.id}`}
                  className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-soft bg-bg2 px-4 py-3 text-sm transition-colors hover:border-primary"
                >
                  <span
                    className="inline-block h-3 w-3 shrink-0 rounded-full border border-white"
                    style={{ background: STATUS_PIN_COLOR[d.status] ?? "#525252", boxShadow: "0 0 0 1px rgba(0,0,0,0.15)" }}
                    aria-hidden
                  />
                  <span className="min-w-0 flex-1 font-semibold text-textDefault">{d.title}</span>
                  <span className="font-mono text-xs text-text3">{d.id}</span>
                  <span className="text-xs text-text2">{MAP_STATUS_LABEL[d.status] ?? d.status}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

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
