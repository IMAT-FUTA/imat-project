import { NextResponse } from "next/server";
import { createSupabaseClient } from "@/lib/supabase/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { isAdminOrOwner } from "@/lib/access";

// Pending data-deletion requests for owners/admins, so the requests a
// member files from their profile are visible and can be handled.
export async function GET() {
  try {
    const supabase = await createSupabaseClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: "You must be signed in." }, { status: 401 });
    }

    const { data: profile } = await supabase
      .from("users")
      .select("role")
      .eq("id", user.id)
      .single();
    const callerRole = profile?.role ?? null;

    if (!isAdminOrOwner(callerRole)) {
      return NextResponse.json(
        { error: "Only owners and admins can see deletion requests." },
        { status: 403 }
      );
    }

    const admin = createSupabaseAdminClient();
    const { data, error } = await admin
      .from("data_deletion_requests")
      .select("id, user_id, status, requested_at, resolved_at, users!data_deletion_requests_user_id_fkey(full_name, email)")
      .eq("status", "pending")
      .order("requested_at", { ascending: true })
      .limit(100);

    if (error) {
      console.error("List deletion requests API: failed to load requests.");
      return NextResponse.json({ error: "Could not load deletion requests." }, { status: 500 });
    }

    return NextResponse.json({ requests: data ?? [] });
  } catch {
    console.error("List deletion requests API error.");
    return NextResponse.json({ error: "Unexpected server error." }, { status: 500 });
  }
}
