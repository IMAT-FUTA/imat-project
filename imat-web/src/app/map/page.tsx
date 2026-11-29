"use client";

import { useEffect, useMemo, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { MapPin, SearchX } from "lucide-react";
import { createSupabaseClient } from "@/lib/supabase/client";
import FilterChips from "@/components/list/FilterChips";
import EmptyState from "@/components/ui/EmptyState";
import { Breadcrumbs } from "@/components/layout/Breadcrumbs";
import { publicStatusGroup } from "@/lib/defects";
import { MAP_STATUSES, MAP_STATUS_LABEL, STATUS_PIN_COLOR } from "@/lib/mapPins";
import type { MapDefect } from "@/components/map/CampusMap";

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
  campus_zone_id: string | null;
  campus_zones: { name: string } | null;
};

export default function CampusMapPage() {
  const [defects, setDefects] = useState<MapRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeStatus, setActiveStatus] = useState("all");
  const [filterCategory, setFilterCategory] = useState("all");

  useEffect(() => {
    const fetchDefects = async () => {
      const supabase = createSupabaseClient();
      const { data, error } = await supabase
        .from("defects")
        .select(`
          id,
          title,
          status,
          category,
          location_lat,
          location_lng,
          campus_zone_id,
          campus_zones(name)
        `)
        .order("created_at", { ascending: false });
      if (data && !error) {
        setDefects(data as unknown as MapRow[]);
      }
      setLoading(false);
    };
    fetchDefects();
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
        zoneName: d.campus_zones?.name ?? null,
      }),
    );
  }, [pinned, activeStatus, filterCategory]);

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
          the issue and a link to its full record. Only reports with a captured GPS location
          appear here. Pins for older reports show an approximate zone location until a real GPS
          location is captured for that defect.
        </p>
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

      <div className="overflow-hidden rounded-lg border border-soft">
        {loading ? (
          <div className="flex h-[420px] w-full items-center justify-center bg-bg2 font-mono text-sm text-text3 sm:h-[520px]">
            Loading map…
          </div>
        ) : (
          <CampusMap defects={visible} />
        )}
      </div>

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
        </div>
      </div>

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
