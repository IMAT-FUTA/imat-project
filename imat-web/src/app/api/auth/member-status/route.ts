import { NextResponse } from "next/server";
import { createSupabaseClient } from "@/lib/supabase/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

// Returns the signed-in user's own member status. The browser client
// cannot read this itself: the users RLS policy only exposes rows with
// status = 'active', so a deactivated member's own row is invisible to
// them. The service-role client reads it, which is what makes the
// login-time block work.
export async function GET() {
  try {
    const supabase = await createSupabaseClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: "You must be signed in." }, { status: 401 });
    }

    const admin = createSupabaseAdminClient();
    const { data, error } = await admin
      .from("users")
      .select("status")
      .eq("id", user.id)
      .single();

    if (error || !data) {
      // No member row yet (e.g. a fresh invite that has not linked a
      // profile). Callers treat this as "no status restriction".
      return NextResponse.json({ status: null });
    }

    return NextResponse.json({ status: data.status });
  } catch {
    console.error("Member status API error.");
    return NextResponse.json({ error: "Unexpected server error." }, { status: 500 });
  }
}
