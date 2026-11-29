import { NextResponse } from "next/server";
import { createSupabaseClient } from "@/lib/supabase/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { toRoleLabel } from "@/lib/roleHierarchy";

// Aggregated volunteer totals for the leaderboard and breakdowns. Any
// signed-in member may see these — they are totals only, never individual
// log detail (members can only read their own logs; admins read all).
// Members have no working-group field on their profile, so the "team"
// breakdown is by role and by activity type instead.
type RawLog = {
  member_id: string | null;
  activity_type: string;
  hours: number;
  verified_by: string | null;
};

type LeaderboardRow = {
  memberId: string;
  name: string;
  role: string;
  verifiedHours: number;
  totalHours: number;
  verifiedEntries: number;
  totalEntries: number;
};

export async function GET() {
  const supabase = await createSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "You must be signed in." }, { status: 401 });
  }

  const admin = createSupabaseAdminClient();
  const [logsResult, usersResult] = await Promise.all([
    admin.from("volunteer_logs").select("member_id, activity_type, hours, verified_by"),
    admin.from("users").select("id, full_name, role").eq("status", "active"),
  ]);

  if (logsResult.error || usersResult.error) {
    console.error("Volunteer stats: failed to load logs or members.");
    return NextResponse.json({ error: "Could not load volunteer totals." }, { status: 500 });
  }

  const logs = (logsResult.data ?? []) as RawLog[];
  const members = new Map<string, { name: string; role: string }>();
  for (const row of usersResult.data ?? []) {
    members.set(row.id, { name: row.full_name, role: row.role });
  }

  const byMember = new Map<string, LeaderboardRow>();
  const byActivity = new Map<string, { activity: string; hours: number; verifiedHours: number; entries: number }>();
  const byRole = new Map<string, { role: string; verifiedHours: number; totalHours: number; memberIds: Set<string> }>();
  const verifiers: Record<string, string> = {};
  let totalHours = 0;
  let verifiedHours = 0;

  for (const log of logs) {
    const hours = Number(log.hours || 0);
    const verified = Boolean(log.verified_by);
    totalHours += hours;
    if (verified) verifiedHours += hours;

    if (log.member_id) {
      const member = members.get(log.member_id);
      const row =
        byMember.get(log.member_id) ??
        {
          memberId: log.member_id,
          name: member?.name ?? "Unknown member",
          role: member?.role ?? "member",
          verifiedHours: 0,
          totalHours: 0,
          verifiedEntries: 0,
          totalEntries: 0,
        };
      row.totalHours += hours;
      row.totalEntries += 1;
      if (verified) {
        row.verifiedHours += hours;
        row.verifiedEntries += 1;
      }
      byMember.set(log.member_id, row);

      const roleKey = member?.role ?? "member";
      const roleRow =
        byRole.get(roleKey) ??
        { role: toRoleLabel(roleKey), verifiedHours: 0, totalHours: 0, memberIds: new Set<string>() };
      roleRow.totalHours += hours;
      if (verified) roleRow.verifiedHours += hours;
      roleRow.memberIds.add(log.member_id);
      byRole.set(roleKey, roleRow);
    }

    const activityRow =
      byActivity.get(log.activity_type) ??
      { activity: log.activity_type, hours: 0, verifiedHours: 0, entries: 0 };
    activityRow.hours += hours;
    activityRow.entries += 1;
    if (verified) activityRow.verifiedHours += hours;
    byActivity.set(log.activity_type, activityRow);

    if (log.verified_by && members.has(log.verified_by)) {
      verifiers[log.verified_by] = members.get(log.verified_by)!.name;
    }
  }

  const leaderboard = [...byMember.values()]
    .sort((a, b) => b.verifiedHours - a.verifiedHours || b.totalHours - a.totalHours)
    .slice(0, 10);

  return NextResponse.json({
    totals: {
      totalHours,
      verifiedHours,
      pendingHours: totalHours - verifiedHours,
      totalEntries: logs.length,
      verifiedEntries: logs.filter((log) => log.verified_by).length,
      memberCount: byMember.size,
    },
    leaderboard,
    byActivity: [...byActivity.values()].sort((a, b) => b.hours - a.hours),
    byRole: [...byRole.values()]
      .map(({ role, verifiedHours: v, totalHours: t, memberIds }) => ({
        role,
        verifiedHours: v,
        totalHours: t,
        memberCount: memberIds.size,
      }))
      .sort((a, b) => b.totalHours - a.totalHours),
    verifiers,
  });
}
