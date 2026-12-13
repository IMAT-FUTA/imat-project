import { NextResponse } from "next/server";
import { createSupabaseClient } from "@/lib/supabase/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

// List all applications for the members' applications page. Any signed-in
// member may read the list (view-only); accept/reject stays owner/admin
// and is enforced in the accept/reject routes. The read goes through the
// service-role client because the applications RLS policies only let
// reviewers read all rows — regular members would otherwise see nothing.
export async function GET() {
  const supabase = await createSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "You must be signed in." }, { status: 401 });
  }

  const admin = createSupabaseAdminClient();

  // Personal data (phone, referee details) is for reviewers only. Every
  // signed-in member may view the list, but non-reviewers get the rows
  // with those fields stripped — the page hides them too, but the API
  // must not leak them either.
  const { data: profile } = await admin
    .from("users")
    .select("role")
    .eq("id", user.id)
    .single();
  const isReviewer = profile?.role === "owner" || profile?.role === "admin";

  const { data, error } = await admin
    .from("applications")
    .select("*")
    .order("created_at", { ascending: false });

  if (error) {
    console.error("List applications API error.");
    return NextResponse.json(
      { error: "Could not load applications." },
      { status: 500 }
    );
  }

  // The exact CGPA is never collected (the form asks Yes/No only), so
  // strip the legacy numeric column from every row — reviewers included.
  const applications = (data ?? []).map((row) => {
    const { cgpa: _cgpa, ...withoutCgpa } = row;
    if (isReviewer) return withoutCgpa;
    const { phone: _phone, referee_name: _refereeName, referee_email: _refereeEmail, ...rest } = withoutCgpa;
    return rest;
  });

  // Prior membership, per applicant email: the review page's history
  // badge shows "Previously a member" for re-applications, so a member
  // from an earlier cycle is recognised even if their old application
  // is long gone. Keyed by lowercased email, filtered to emails that
  // are actually in this list — nothing else about members leaks out.
  const listedEmails = new Set(
    (data ?? []).map((row) => String(row.email ?? "").toLowerCase()).filter(Boolean),
  );
  const priorMembers: Record<string, string> = {};
  if (listedEmails.size > 0) {
    const { data: memberRows } = await admin.from("users").select("email, status");
    for (const row of memberRows ?? []) {
      const key = String(row.email ?? "").toLowerCase();
      if (listedEmails.has(key)) {
        priorMembers[key] = String(row.status ?? "");
      }
    }
  }

  return NextResponse.json({ applications, priorMembers });
}
