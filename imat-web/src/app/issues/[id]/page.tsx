import { createSupabaseClient } from "@/lib/supabase/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { notFound } from "next/navigation";
import { buildPageMetadata } from "@/lib/seo";
import PublicDefectDetail, {
  type LinkedEvidence,
  type PublicDefect,
} from "./PublicDefectDetail";
import type { TimelineEntry } from "@/components/defects/DefectTimeline";

export const dynamic = "force-dynamic";

const DEFECT_COLUMNS =
  "id, title, description, category, defect_type, affected_area_sqm, status, created_at, photos, location_lat, location_lng, location_source, campus_zone_id, campus_zones(name)";

async function loadDefect(defectId: string) {
  const supabase = await createSupabaseClient();
  const { data, error } = await supabase
    .from("defects")
    .select(DEFECT_COLUMNS)
    .eq("id", defectId)
    .single();

  if (error || !data) return null;

  const { data: evidence } = await supabase
    .from("evidence_gallery")
    .select("id, title, description, before_image_url, after_image_url, before_caption, after_caption")
    .eq("defect_id", defectId)
    .eq("status", "published")
    .eq("is_active", true)
    .order("sort_order", { ascending: true })
    .order("created_at", { ascending: false });

  // The public timeline shows statuses + dates only — notes and officer
  // names are internal. It is read with the service-role client because
  // the defect_history RLS read policy requires a signed-in member.
  const admin = createSupabaseAdminClient();
  const { data: historyRows } = await admin
    .from("defect_history")
    .select("id, old_status, new_status, changed_at")
    .eq("defect_id", defectId)
    .order("changed_at", { ascending: false });

  return {
    defect: data as unknown as PublicDefect,
    linkedEvidence: (evidence ?? []) as LinkedEvidence[],
    history: ((historyRows ?? []) as Array<{ id: string; old_status: string | null; new_status: string; changed_at: string }>).map(
      (r): TimelineEntry => ({
        id: r.id,
        oldStatus: r.old_status,
        newStatus: r.new_status,
        note: null,
        changedAt: r.changed_at,
        changerName: null,
      }),
    ),
    // Previous / Next + "More in {zone}" follow the tracker's default
    // order (newest first): Previous is the newer report, Next the older.
    ...await loadNeighbours(supabase, defectId, (data as unknown as PublicDefect).campus_zone_id),
  };
}

type Neighbour = { id: string; title: string };

async function loadNeighbours(
  supabase: Awaited<ReturnType<typeof createSupabaseClient>>,
  defectId: string,
  zoneId: string | null,
): Promise<{
  prev: Neighbour | null;
  next: Neighbour | null;
  moreInZone: Neighbour[];
}> {
  const { data } = await supabase
    .from("defects")
    .select("id, title, campus_zone_id")
    .order("created_at", { ascending: false });
  const rows = ((data ?? []) as Array<{ id: string; title: string; campus_zone_id: string | null }>);
  const index = rows.findIndex((row) => row.id === defectId);
  const prev = index > 0 ? { id: rows[index - 1].id, title: rows[index - 1].title } : null;
  const next =
    index >= 0 && index < rows.length - 1
      ? { id: rows[index + 1].id, title: rows[index + 1].title }
      : null;
  const moreInZone = zoneId
    ? rows
        .filter((row) => row.campus_zone_id === zoneId && row.id !== defectId)
        .slice(0, 3)
        .map((row) => ({ id: row.id, title: row.title }))
    : [];
  return { prev, next, moreInZone };
}

function toDescription(text: string): string {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > 160 ? `${flat.substring(0, 157)}...` : flat;
}

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const loaded = await loadDefect(id);

  if (!loaded) return { title: "Issue not found · IMAT FUTA" };

  const { defect } = loaded;

  return buildPageMetadata({
    title: `${defect.title} · IMAT FUTA Issues`,
    description: toDescription(defect.description),
    path: `/issues/${defect.id}`,
    image:
      defect.photos && defect.photos.length > 0
        ? { url: defect.photos[0], alt: `Evidence photo for ${defect.title}` }
        : undefined,
  });
}

export default async function PublicDefectDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const loaded = await loadDefect(id);

  // Missing issues 404 (renders src/app/not-found.tsx) instead of showing
  // a generic page — a real issue page always carries its own title.
  if (!loaded) notFound();

  return (
    <PublicDefectDetail
      defect={loaded.defect}
      linkedEvidence={loaded.linkedEvidence}
      history={loaded.history}
      prev={loaded.prev}
      next={loaded.next}
      moreInZone={loaded.moreInZone}
    />
  );
}
