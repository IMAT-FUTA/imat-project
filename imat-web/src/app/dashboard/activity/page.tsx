import { redirect } from "next/navigation";
import { Suspense } from "react";
import { revalidatePath } from "next/cache";
import { createSupabaseClient } from "@/lib/supabase/server";
import { Activity } from "lucide-react";
import { canModerateActivity } from "@/lib/access";
import ActivityTimelineClient, { type EntityLink } from "./ActivityTimelineClient";
import Link from "next/link";
import { Breadcrumbs } from "@/components/layout/Breadcrumbs";

export const dynamic = "force-dynamic";

type ActivityLog = {
  id: string;
  event_type: string;
  entity_type: string;
  entity_id: string | null;
  title: string;
  details: Record<string, unknown> | null;
  created_at: string;
  actor: { full_name: string | null; email: string | null } | null;
};

async function deleteActivityLog(formData: FormData) {
  "use server";

  const id = String(formData.get("id") ?? "").trim();
  if (!id) return;

  const supabase = await createSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login");
  }

  const { data: profile } = await supabase
    .from("users")
    .select("role")
    .eq("id", user.id)
    .single();

  if (!canModerateActivity(profile?.role)) {
    redirect("/dashboard");
  }

  await supabase.from("activity_logs").delete().eq("id", id);
  // No redirect here on purpose: redirecting reloads the page and wipes
  // the viewer's active family filter. Revalidation refreshes the list
  // in place.
  revalidatePath("/dashboard/activity");
}

export default async function ActivityPage({
  searchParams,
}: {
  searchParams: Promise<{ limit?: string; family?: string; q?: string }>;
}) {
  const { limit: limitParam, family, q } = await searchParams;
  const limit = Math.max(200, Math.min(2000, Number(limitParam) || 200));
  // "Load more" keeps the timeline's family/search filters — otherwise
  // loading more entries would wipe the viewer's active filter.
  const loadMoreParams = new URLSearchParams();
  loadMoreParams.set("limit", String(limit + 200));
  if (family) loadMoreParams.set("family", family);
  if (q) loadMoreParams.set("q", q);
  const supabase = await createSupabaseClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login");
  }

  const { data: profile } = await supabase
    .from("users")
    .select("role")
    .eq("id", user.id)
    .single();

  const canModerate = canModerateActivity(profile?.role);

  const [{ data }, { count: totalCount }] = await Promise.all([
    supabase
      .from("activity_logs")
      .select("id, event_type, entity_type, entity_id, title, details, created_at, actor:users!activity_logs_actor_id_fkey(full_name, email)")
      .order("created_at", { ascending: false })
      .limit(limit),
    supabase.from("activity_logs").select("id", { count: "exact", head: true }),
  ]);

  const logs = (data ?? []) as unknown as ActivityLog[];
  const total = totalCount ?? logs.length;

  // Resolve entity references to real pages so the timeline never shows a
  // bare id: defects, broadcasts, wiki pages, evidence items, applications.
  const idsByType = new Map<string, string[]>();
  for (const log of logs) {
    if (!log.entity_id) continue;
    const list = idsByType.get(log.entity_type) ?? [];
    if (!list.includes(log.entity_id)) list.push(log.entity_id);
    idsByType.set(log.entity_type, list);
  }
  const entityLinks: Record<string, EntityLink> = {};
  const defectIds = idsByType.get("defect") ?? [];
  if (defectIds.length > 0) {
    const { data: defectRows } = await supabase.from("defects").select("id, title").in("id", defectIds);
    for (const row of (defectRows ?? []) as { id: string; title: string }[]) {
      entityLinks[row.id] = { label: `${row.id} — ${row.title}`, href: `/dashboard/defects/${row.id}` };
    }
  }
  const announcementIds = idsByType.get("announcement") ?? [];
  if (announcementIds.length > 0) {
    const { data: rows } = await supabase.from("announcements").select("id, title").in("id", announcementIds);
    for (const row of (rows ?? []) as { id: string; title: string }[]) {
      entityLinks[row.id] = { label: row.title, href: `/dashboard/news#announcement-${row.id}` };
    }
  }
  const wikiIds = idsByType.get("wiki_page") ?? [];
  if (wikiIds.length > 0) {
    const { data: rows } = await supabase.from("wiki_pages").select("id, title, slug").in("id", wikiIds);
    for (const row of (rows ?? []) as { id: string; title: string; slug: string }[]) {
      entityLinks[row.id] = { label: row.title, href: `/dashboard/wiki/${row.slug}` };
    }
  }
  const evidenceIds = idsByType.get("evidence") ?? [];
  if (evidenceIds.length > 0) {
    const { data: rows } = await supabase.from("evidence_gallery").select("id, title").in("id", evidenceIds);
    for (const row of (rows ?? []) as { id: string; title: string }[]) {
      entityLinks[row.id] = { label: row.title, href: `/dashboard/evidence#evidence-${row.id}` };
    }
  }
  const applicationIds = idsByType.get("application") ?? [];
  if (applicationIds.length > 0) {
    const { data: rows } = await supabase.from("applications").select("id, applicant_name").in("id", applicationIds);
    for (const row of (rows ?? []) as { id: string; applicant_name: string }[]) {
      entityLinks[row.id] = { label: row.applicant_name, href: "/dashboard/applications" };
    }
  }

   return (
     <div className="mx-auto max-w-5xl animate-in fade-in duration-500 px-4 pb-16 pt-6 sm:px-6">
       <Breadcrumbs className="mb-8" />

      <div className="mb-8">
        <div className="inline-flex items-center gap-2 text-primary font-mono text-sm uppercase tracking-wider bg-primary/10 px-3 py-1 rounded-full border border-primary/20 mb-4">
          <Activity size={16} /> Activity Timeline
        </div>
        <h1 className="text-2xl md:text-3xl font-bold text-textDefault mb-2">System changes and decision trail</h1>
        <p className="text-text2">Automatic activity feed for key operational actions across defects, reports, campaigns, and wiki updates.</p>
        <p className="mt-2 text-sm text-text3">
          Showing the latest {logs.length} of {total} entries.
        </p>
      </div>

      {logs.length === 0 ? (
        <div className="empty-state">
          No activity recorded yet.
        </div>
      ) : (
        <>
          <Suspense fallback={<div className="p-12 text-center text-text3 font-mono">Loading activity...</div>}>
            <ActivityTimelineClient
              logs={logs}
              entityLinks={entityLinks}
              canModerate={canModerate}
              deleteActivityLog={deleteActivityLog}
            />
          </Suspense>
          {total > logs.length && (
            <div className="mt-6 text-center">
              <Link
                href={`/dashboard/activity?${loadMoreParams.toString()}`}
                className="inline-flex items-center gap-2 rounded-lg border border-soft bg-bg2 px-4 py-2 text-sm font-semibold text-textDefault hover:border-primary hover:text-primary transition-colors"
              >
                Load 200 more
              </Link>
            </div>
          )}
        </>
      )}
    </div>
  );
}

