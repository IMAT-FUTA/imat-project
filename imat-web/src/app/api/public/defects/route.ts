import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";

// One cached public feed for the tracker + map: the defect rows, visible
// comment counts, zones and total the pages used to fetch straight from
// Supabase on every load (2–4 PostgREST calls per visitor, no cache, no
// limit). The edge cache below lets a crowd share one response; every
// write path that changes what this feed serves revalidates it on demand
// (report creation, dashboard lifecycle actions, comment create/hide/
// delete), so the 30s max-age is only a fallback bound, never the normal
// delay. No auth required — the response carries exactly the columns the
// public pages already show, read through the anon key under the same
// RLS policies as the old client-side queries.
const CACHE_CONTROL = "public, max-age=30, stale-while-revalidate=120";
const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 100;

const DEFECT_COLUMNS =
  "id,title,description,category,status,created_at,updated_at,photos,campus_zone_id,location_lat,location_lng,campus_zones(name)";

function createFeedClient() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!supabaseUrl || !anonKey) {
    throw new Error("Supabase credentials are missing.");
  }
  return createClient(supabaseUrl, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

function parseLimit(raw: string | null): number {
  const parsed = Number.parseInt(raw ?? "", 10);
  if (!Number.isFinite(parsed)) return DEFAULT_LIMIT;
  return Math.min(Math.max(parsed, 1), MAX_LIMIT);
}

function parseOffset(raw: string | null): number {
  const parsed = Number.parseInt(raw ?? "", 10);
  if (!Number.isFinite(parsed)) return 0;
  return Math.max(parsed, 0);
}

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const limit = parseLimit(url.searchParams.get("limit"));
    const offset = parseOffset(url.searchParams.get("offset"));
    const supabase = createFeedClient();

    const [
      defectsResult,
      reportedResult,
      assessedResult,
      escalatedResult,
      worksResult,
      resolvedResult,
      zonesResult,
    ] = await Promise.all([
      supabase
        .from("defects")
        .select(DEFECT_COLUMNS, { count: "exact" })
        .order("created_at", { ascending: false })
        .range(offset, offset + limit - 1),
      supabase.from("defects").select("id", { count: "exact", head: true }).eq("status", "reported"),
      supabase.from("defects").select("id", { count: "exact", head: true }).eq("status", "assessed"),
      supabase.from("defects").select("id", { count: "exact", head: true }).eq("status", "escalated"),
      supabase
        .from("defects")
        .select("id", { count: "exact", head: true })
        .eq("status", "acknowledged_by_works"),
      supabase.from("defects").select("id", { count: "exact", head: true }).eq("status", "resolved"),
      supabase.from("campus_zones").select("id, name").order("name", { ascending: true }),
    ]);

    const firstError =
      defectsResult.error ??
      reportedResult.error ??
      assessedResult.error ??
      escalatedResult.error ??
      worksResult.error ??
      resolvedResult.error ??
      zonesResult.error;
    if (firstError) throw firstError;

    const defects = (defectsResult.data ?? []) as Array<{ id: string }>;
    const total = defectsResult.count ?? 0;

    // Visible public comment counts for the returned page only — same
    // visibility as the detail page (public and not hidden, replies
    // included), so card counts and detail counts agree.
    const commentCounts: Record<string, number> = {};
    const ids = defects.map((d) => d.id);
    if (ids.length > 0) {
      const { data: commentRows, error } = await supabase
        .from("defect_comments")
        .select("defect_id")
        .in("defect_id", ids)
        .eq("is_public", true)
        .eq("is_hidden", false);
      if (error) throw error;
      for (const row of (commentRows ?? []) as Array<{ defect_id: string }>) {
        commentCounts[row.defect_id] = (commentCounts[row.defect_id] ?? 0) + 1;
      }
    }

    return NextResponse.json(
      {
        defects: defectsResult.data ?? [],
        commentCounts,
        zones: zonesResult.data ?? [],
        total,
        statusCounts: {
          all: total,
          reported: reportedResult.count ?? 0,
          under_assessment: assessedResult.count ?? 0,
          escalated: escalatedResult.count ?? 0,
          acknowledged_by_works: worksResult.count ?? 0,
          resolved: resolvedResult.count ?? 0,
        },
        limit,
        offset,
      },
      { headers: { "Cache-Control": CACHE_CONTROL } },
    );
  } catch {
    console.error("Public defects feed failed.");
    return NextResponse.json({ error: "Unable to load issues." }, { status: 500 });
  }
}
