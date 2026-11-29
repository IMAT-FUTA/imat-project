import { NextResponse } from "next/server";
import { createSupabaseClient } from "@/lib/supabase/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { isAdminOrOwner } from "@/lib/access";

// Mark a data-deletion request handled (completed) or dismissed (rejected).
// The actual deletion of the member's data stays owner-executed by hand;
// this only records that the request has been dealt with.
export async function POST(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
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
        { error: "Only owners and admins can resolve deletion requests." },
        { status: 403 }
      );
    }

    const body = await _request.json().catch(() => ({}));
    const status = body?.status === "rejected" ? "rejected" : "completed";

    const admin = createSupabaseAdminClient();
    const { error } = await admin
      .from("data_deletion_requests")
      .update({ status, resolved_at: new Date().toISOString(), resolved_by: user.id })
      .eq("id", id)
      .eq("status", "pending");

    if (error) {
      console.error("Resolve deletion request API: update failed.");
      return NextResponse.json({ error: "Could not resolve this request." }, { status: 500 });
    }

    return NextResponse.json({ ok: true });
  } catch {
    console.error("Resolve deletion request API error.");
    return NextResponse.json({ error: "Unexpected server error." }, { status: 500 });
  }
}
