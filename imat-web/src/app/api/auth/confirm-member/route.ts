import { NextResponse } from "next/server";
import { createSupabaseClient } from "@/lib/supabase/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

// Confirms the signed-in member: flips their own row from 'pending' to
// 'active'. Called by /auth/set-password right after the password is
// set — a member is only confirmed once they have set their password.
// Idempotent: a member who is already active (e.g. a password reset)
// is left alone and still gets { ok: true }.
export async function POST() {
  try {
    const supabase = await createSupabaseClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: "You must be signed in." }, { status: 401 });
    }

    const admin = createSupabaseAdminClient();
    const { error } = await admin
      .from("users")
      .update({ status: "active" })
      .eq("id", user.id)
      .eq("status", "pending");

    if (error) {
      console.error("Confirm member: failed to confirm membership.");
      return NextResponse.json(
        { error: "Could not confirm your membership." },
        { status: 500 }
      );
    }

    return NextResponse.json({ ok: true });
  } catch {
    console.error("Confirm member API error.");
    return NextResponse.json({ error: "Unexpected server error." }, { status: 500 });
  }
}
