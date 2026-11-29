import { NextResponse } from "next/server";
import { createSupabaseClient } from "@/lib/supabase/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { isAdminOrOwner } from "@/lib/access";

// Member directory for owners/admins: every member in every status, so
// deactivated and graduated members can be managed. Regular members keep
// using the browser client, which (via RLS) only ever sees active members.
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
        { error: "Only owners and admins can list all members." },
        { status: 403 }
      );
    }

    const admin = createSupabaseAdminClient();
    const { data, error } = await admin
      .from("users")
      .select("id, full_name, email, role, status, level, phone, joined_at, avatar_url, zone_id")
      .order("joined_at", { ascending: true })
      .limit(500);

    if (error) {
      console.error("List members API: failed to load members.");
      return NextResponse.json({ error: "Could not load members." }, { status: 500 });
    }

    return NextResponse.json({ members: data ?? [] });
  } catch {
    console.error("List members API error.");
    return NextResponse.json({ error: "Unexpected server error." }, { status: 500 });
  }
}
