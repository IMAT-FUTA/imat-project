// Shared intake-cycle helpers: date rules and the "one open window"
// rule, used by the cycle create/update routes, the application
// accept route and the apply route so the rules cannot drift apart.
import { createSupabaseClient } from "@/lib/supabase/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { isAdminOrOwner } from "@/lib/access";

type AdminClient = ReturnType<typeof createSupabaseAdminClient>;

// A date picked "now" in the form reaches the server a few seconds
// later; a picked time inside this grace still counts as "now".
export const CYCLE_DATE_GRACE_MS = 60_000;

export function isInPast(iso: string, now = new Date()): boolean {
  return new Date(iso).getTime() < now.getTime() - CYCLE_DATE_GRACE_MS;
}

/** The currently open intake window (most recently created), if any. */
export async function findOpenCycle(
  admin: AdminClient,
  excludeId?: string
): Promise<{ id: string } | null> {
  let query = admin
    .from("intake_cycles")
    .select("id")
    .eq("is_active", true)
    .order("created_at", { ascending: false })
    .limit(1);
  if (excludeId) query = query.neq("id", excludeId);
  const { data } = await query.maybeSingle();
  return (data as { id: string } | null) ?? null;
}

/** Error string when another cycle is already open, else null. */
export async function otherOpenCycleError(
  admin: AdminClient,
  excludeId?: string
): Promise<string | null> {
  const open = await findOpenCycle(admin, excludeId);
  return open
    ? "Another cycle is already open — close it before opening a new one."
    : null;
}

/** Owner/admin gate shared by the intake-cycle management routes. */
export async function requireCycleManager(): Promise<
  { user: { id: string } } | { error: string; status: 401 | 403 }
> {
  const supabase = await createSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) return { error: "You must be signed in.", status: 401 as const };

  const { data: profile } = await supabase
    .from("users")
    .select("role")
    .eq("id", user.id)
    .single();

  if (!isAdminOrOwner(profile?.role ?? null)) {
    return { error: "Only owners and admins can manage intake cycles.", status: 403 as const };
  }

  return { user };
}
