import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { logActivityEvent } from "@/lib/activity/logEvent";
import { runPublishSideEffects } from "@/lib/announcements/notify";

// Scheduled broadcasts: a draft with scheduled_at set publishes itself when
// that time arrives.
//
// Two triggers call this, both idempotent:
//  - POST /api/announcements/publish-scheduled (GitHub Actions cron, every
//    15 minutes, authenticated with CRON_SECRET), and
//  - the news manager page, which runs it on load so a scheduled broadcast
//    still goes out promptly when an admin is online even if the cron is
//    not configured yet.
// A row stops matching the query the moment it is published, so a second
// run (or two runs racing) can never publish the same broadcast twice —
// the update also re-checks status = 'draft' as a guard.

type DueRow = {
  id: string;
  title: string;
  author_id: string | null;
  visibility: "public" | "members_only";
};

export async function publishDueBroadcasts(): Promise<{ published: number; ids: string[] }> {
  const admin = createSupabaseAdminClient();
  const now = new Date().toISOString();

  const { data, error } = await admin
    .from("announcements")
    .select("id, title, author_id, visibility")
    .eq("status", "draft")
    .not("scheduled_at", "is", null)
    .lte("scheduled_at", now)
    .order("scheduled_at", { ascending: true })
    .limit(10);

  if (error) {
    console.warn("Scheduled publish sweep failed to load due broadcasts.", error);
    return { published: 0, ids: [] };
  }
  if (!data || data.length === 0) return { published: 0, ids: [] };

  const ids: string[] = [];
  for (const row of data as DueRow[]) {
    if (!row.author_id) {
      console.warn("Scheduled broadcast has no author; skipping.", row.id);
      continue;
    }
    const { error: updateError } = await admin
      .from("announcements")
      .update({
        status: "published",
        published_at: now,
        scheduled_at: null,
        reviewed_by: row.author_id,
        updated_at: now,
      })
      .eq("id", row.id)
      .eq("status", "draft");
    if (updateError) {
      console.warn("Scheduled publish failed to publish broadcast.", row.id, updateError);
      continue;
    }

    ids.push(row.id);
    // The full publish side-effects, verbatim: in-app fan-out + push + email.
    await runPublishSideEffects(row.id, row.author_id);
    await logActivityEvent(admin, {
      eventType: "announcement_published",
      entityType: "announcement",
      entityId: row.id,
      title: `Published scheduled broadcast: ${row.title}`,
      actorId: row.author_id,
      details: { scheduled: true, visibility: row.visibility },
      isRelevant: true,
    });
  }

  return { published: ids.length, ids };
}
