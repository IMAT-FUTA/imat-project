"use server";

import { createSupabaseClient } from "@/lib/supabase/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { deliverNotification } from "@/lib/notifications/deliver";

/** A signed-in member asks for their personal data to be deleted (NDPA
 * erasure). The request is recorded and every active owner/admin is
 * notified; the actual deletion stays owner-executed — a person reviews
 * what to remove, because public defect reports stay on the public
 * record without the requester's name attached. */
export async function requestDataDeletion(): Promise<{ ok: boolean; error?: string }> {
  try {
    const supabase = await createSupabaseClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return { ok: false, error: "You must be signed in." };

    const admin = createSupabaseAdminClient();

    const { data: existing } = await admin
      .from("data_deletion_requests")
      .select("id")
      .eq("user_id", user.id)
      .eq("status", "pending")
      .maybeSingle();
    if (existing) {
      return { ok: false, error: "You already have a pending deletion request." };
    }

    const { error } = await admin
      .from("data_deletion_requests")
      .insert({ user_id: user.id, status: "pending" });
    if (error) {
      console.error("Data deletion request: insert failed.");
      return { ok: false, error: "Could not record your request. Try again." };
    }

    const { data: profile } = await admin
      .from("users")
      .select("full_name, email")
      .eq("id", user.id)
      .single();
    const { data: managers } = await admin
      .from("users")
      .select("id")
      .in("role", ["owner", "admin"])
      .eq("status", "active");

    await deliverNotification({
      recipientIds: (managers ?? []).map((m) => m.id),
      actorId: user.id,
      type: "system",
      event: "approvals",
      title: "Data deletion requested",
      body: `${profile?.full_name ?? profile?.email ?? "A member"} asked for their personal data to be deleted. See the member directory to handle it.`,
      href: "/dashboard/directory",
    });

    return { ok: true };
  } catch {
    console.error("Data deletion request error.");
    return { ok: false, error: "Unexpected server error." };
  }
}
