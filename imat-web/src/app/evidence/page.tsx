"use client";

import { Suspense, useEffect, useMemo, useState } from "react";
import { FolderKanban, Camera } from "lucide-react";
import Link from "next/link";
import { PublicListSkeleton } from "@/components/ui/skeleton";
import { createSupabaseClient } from "@/lib/supabase/client";
import EvidenceGalleryGrid, { type EvidenceGalleryItem } from "@/components/evidence/EvidenceGalleryGrid";
import EvidenceFilterBar from "@/components/evidence/EvidenceFilterBar";
import {
  DEFAULT_EVIDENCE_FILTERS,
  filterEvidenceItems,
  sortEvidenceItems,
  type EvidenceFilterState,
  type EvidenceSort,
} from "@/lib/evidenceFilters";
import { useListUrlState } from "@/lib/useListUrlState";
import { Breadcrumbs } from "@/components/layout/Breadcrumbs";

export default function EvidencePage() {
  return (
    <Suspense fallback={<PublicListSkeleton variant="cards" />}>
      <EvidenceContent />
    </Suspense>
  );
}

function EvidenceContent() {
  // Search + category + defect + zone + sort live in the URL
  // (?q=&category=&defect=&zone=&sort=) so Back, refresh, and a shared
  // link restore the gallery.
  const [urlFilters, updateUrlFilters] = useListUrlState(
    { q: "", category: "All", defect: "all", zone: "all", sort: "gallery" },
    { allowed: { sort: ["gallery", "newest", "oldest", "defect"] } },
  );
  const filters: EvidenceFilterState = useMemo(
    () => ({
      query: urlFilters.q,
      category: urlFilters.category,
      defectId: urlFilters.defect,
      zoneId: urlFilters.zone,
      sort: urlFilters.sort as EvidenceSort,
    }),
    [urlFilters],
  );
  const setFilters = (next: EvidenceFilterState) =>
    updateUrlFilters({
      q: next.query,
      category: next.category,
      defect: next.defectId,
      zone: next.zoneId,
      sort: next.sort,
    });
  const [items, setItems] = useState<EvidenceGalleryItem[]>([]);
  const [loading, setLoading] = useState(true);
  // Main-content grid: 9 cards at a time with "Show more", so the page
  // never grows unboundedly as repairs are documented.
  const [visibleCount, setVisibleCount] = useState(9);

  useEffect(() => {
    const loadEvidence = async () => {
      const supabase = createSupabaseClient();
      const { data } = await supabase
        .from("evidence_gallery")
        .select("id, title, description, category, before_image_url, after_image_url, before_caption, after_caption, sort_order, created_at, is_active, defect_id, defects!inner(id)")
        .eq("is_active", true)
        .eq("status", "published")
        // Same rule as the homepage board: only evidence whose linked
        // defect is currently resolved is shown. The inner join also
        // hides unlinked evidence.
        .eq("defects.status", "resolved")
        .order("sort_order", { ascending: true })
        .order("created_at", { ascending: false });

      const rows = (data ?? []) as EvidenceGalleryItem[];
      const defectIds = Array.from(new Set(rows.map((row) => row.defect_id).filter((id): id is string => Boolean(id))));
      if (defectIds.length > 0) {
        const { data: defects } = await supabase
          .from("defects")
          .select("id, title, status, campus_zone_id, campus_zones(name)")
          .in("id", defectIds);
        const byId = new Map(
          ((defects ?? []) as unknown as Array<{
            id: string;
            title: string;
            status: string;
            campus_zone_id: string | null;
            campus_zones: { name: string } | null;
          }>).map((d) => [
            d.id,
            {
              id: d.id,
              title: d.title,
              status: d.status,
              campus_zone_id: d.campus_zone_id,
              zone_name: d.campus_zones?.name ?? null,
            },
          ]),
        );
        for (const row of rows) {
          row.defect = row.defect_id ? byId.get(row.defect_id) ?? null : null;
        }
      }
      setItems(rows);
      setLoading(false);
    };

    void loadEvidence();
  }, []);

  const categories = useMemo(() => ["All", ...Array.from(new Set(items.map((item) => item.category)))], [items]);
  const categoryCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const item of items) counts[item.category] = (counts[item.category] ?? 0) + 1;
    return counts;
  }, [items]);
  const defectOptions = useMemo(() => {
    const byId = new Map<string, { id: string; title: string }>();
    for (const item of items) {
      if (item.defect) byId.set(item.defect.id, { id: item.defect.id, title: item.defect.title });
    }
    return [...byId.values()].sort((a, b) => a.id.localeCompare(b.id));
  }, [items]);
  const zoneOptions = useMemo(() => {
    const byId = new Map<string, { id: string; name: string }>();
    for (const item of items) {
      const zoneId = item.defect?.campus_zone_id;
      const zoneName = item.defect?.zone_name;
      if (zoneId && zoneName) byId.set(zoneId, { id: zoneId, name: zoneName });
    }
    return [...byId.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [items]);

  const filteredItems = useMemo(
    () => sortEvidenceItems(filterEvidenceItems(items, filters), filters.sort),
    [filters, items],
  );

  // "Show more" resets when the filters change.
  useEffect(() => {
    setVisibleCount(9);
  }, [filters]);

  // A shared #evidence-<id> link must still open its card even when the
  // card sits past the first "Show more" page — expand the visible rows
  // to include it. The grid resolves the hash from the items it receives,
  // so the slice must cover the target (its [items] effect re-runs when
  // the slice grows and opens the modal).
  useEffect(() => {
    if (typeof window === "undefined" || filteredItems.length === 0) return;
    const expandToHashTarget = () => {
      const match = window.location.hash.match(/^#evidence-(.+)$/);
      if (!match) return;
      const key = match[1];
      let index = filteredItems.findIndex((entry) => entry.id === key);
      if (index === -1) {
        const prefixed = filteredItems
          .map((entry, i) => ({ entry, i }))
          .filter(({ entry }) => entry.id.startsWith(key));
        index = prefixed.length === 1 ? prefixed[0].i : -1;
      }
      if (index >= 0) {
        setVisibleCount((count) => Math.max(count, Math.ceil((index + 1) / 9) * 9));
      }
    };
    expandToHashTarget();
    window.addEventListener("hashchange", expandToHashTarget);
    return () => window.removeEventListener("hashchange", expandToHashTarget);
  }, [filteredItems]);

  return (
    <div className="mx-auto flex min-h-screen max-w-6xl flex-col px-4 py-12 sm:px-6">
      <Breadcrumbs className="mb-8" />

      <div className="hero-panel mb-8 p-5 sm:p-7">
        <div className="mb-4 inline-flex items-center gap-2 rounded border border-accent/40 bg-accent/10 px-3 py-1 text-xs font-mono font-black uppercase tracking-wider text-accent">
          <FolderKanban size={14} /> Before / After Evidence Board
        </div>
        <h1 className="mb-4 text-3xl font-black text-textDefault md:text-5xl">Evidence Gallery</h1>
        <p className="max-w-2xl text-sm leading-relaxed text-text2 sm:text-base">
          A continuous, documented record of infrastructural defects on the FUTA campus. Each card shows the original condition — and, once the repair is done, the after state. Items still being worked on show the before photo with the repair pending.
        </p>
      </div>

      <div className="mb-8 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 flex-1">
          <EvidenceFilterBar
            filters={filters}
            onChange={setFilters}
            options={{ categories, defects: defectOptions, zones: zoneOptions }}
            resultCount={filteredItems.length}
            totalCount={items.length}
            categoryCounts={categoryCounts}
          />
        </div>
        {/* The only report link used to be in the zero-items empty state,
            so it vanished exactly when the gallery was useful. */}
        <Link href="/report" className="btn-accent btn-sm shrink-0">
          Report an issue
        </Link>
      </div>

      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {Array.from({ length: 6 }).map((_, index) => (
            <div key={index} className="animate-pulse rounded-lg border border-borderDark bg-bg2 p-4">
              <div className="mb-3 h-4 w-2/3 rounded bg-bg3" />
              <div className="mb-4 h-5 w-1/2 rounded bg-bg3" />
              <div className="grid grid-cols-2 gap-3">
                <div className="aspect-[4/3] rounded-md bg-bg3" />
                <div className="aspect-[4/3] rounded-md bg-bg3" />
              </div>
              <div className="mt-4 h-3 w-full rounded bg-bg3" />
              <div className="mt-2 h-3 w-3/4 rounded bg-bg3" />
            </div>
          ))}
        </div>
      ) : filteredItems.length === 0 ? (
        <div className="empty-state">
          <Camera size={28} className="mx-auto mb-3 text-text3" />
          {items.length === 0 ? (
            <>
              <p className="font-bold text-textDefault">No evidence items have been published yet.</p>
              <p className="mt-1">Nothing has been repaired and documented yet — see what is still open on the tracker.</p>
              <Link href="/issues" className="btn btn-accent btn-sm mt-4">
                Browse the issue tracker
              </Link>
            </>
          ) : (
            <>
              <p className="font-bold text-textDefault">No evidence matches these filters.</p>
              <p className="mt-1">Try a different search or clear the filters to see the full gallery.</p>
              <button
                type="button"
                onClick={() => setFilters(DEFAULT_EVIDENCE_FILTERS)}
                className="btn btn-accent btn-sm mt-4"
              >
                Clear filters
              </button>
            </>
          )}
        </div>
      ) : (
        <>
          <EvidenceGalleryGrid items={filteredItems.slice(0, visibleCount)} mobileHorizontal={false} compact className="md:overflow-visible" />
          {filteredItems.length > visibleCount && (
            <div className="mt-8 text-center">
              <button
                type="button"
                onClick={() => setVisibleCount((count) => count + 9)}
                className="btn-outline btn-sm"
              >
                Show more evidence ({filteredItems.length - visibleCount} remaining)
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
