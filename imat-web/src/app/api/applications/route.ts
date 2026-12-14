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
    .is("deleted_at", null)
    .order("created_at", { ascending: false });

  if (error) {
    console.error("List applications API error.");
    return NextResponse.json(
      { error: "Could not load applications." },
      { status: 500 }
    );
  }

  // Re-application history: every row for an email — including cards
  // removed from the queue — so a later application still shows what
  // happened to the earlier ones. Only id, status and date travel here,
  // no personal data, so it is safe for every signed-in member. A
  // failed history read must not fail the list: it falls back to empty.
  const { data: historyRows, error: historyError } = await admin
    .from("applications")
    .select("id, email, status, created_at")
    .order("created_at", { ascending: true });

  if (historyError) {
    console.error("List applications history error.");
  }

  const historyByEmail = new Map<
    string,
    Array<{ id: string; status: string; created_at: string }>
  >();
  for (const row of historyRows ?? []) {
    const key = String(row.email).toLowerCase();
    const list = historyByEmail.get(key) ?? [];
    list.push({ id: row.id, status: row.status, created_at: row.created_at });
    historyByEmail.set(key, list);
  }

  const earlierHistory = (app: { id: string; email: string; created_at: string }) =>
    (historyByEmail.get(String(app.email).toLowerCase()) ?? [])
      .filter(
        (other) =>
          other.id !== app.id &&
          new Date(other.created_at).getTime() < new Date(app.created_at).getTime()
      )
      .map((other) => ({ status: other.status, submittedAt: other.created_at }));

  // Messages from the applicant about their own application — today
  // only a waitlisted applicant asking to move up the waitlist. One row
  // per request, oldest first, shown under the card. Same visibility as
  // review notes (every signed-in member sees the list). A failed
  // messages read must not fail the list: it falls back to empty.
  const messagesByApplication = new Map<
    string,
    Array<{ id: string; kind: string; body: string; createdAt: string }>
  >();
  const listedIds = (data ?? []).map((row) => row.id);
  if (listedIds.length > 0) {
    const { data: messageRows, error: messagesError } = await admin
      .from("application_messages")
      .select("id, application_id, kind, body, created_at")
      .in("application_id", listedIds)
      .order("created_at", { ascending: true });

    if (messagesError) {
      console.error("List applications messages error.");
    }

    for (const row of messageRows ?? []) {
      const key = String(row.application_id);
      const list = messagesByApplication.get(key) ?? [];
      list.push({
        id: String(row.id),
        kind: String(row.kind),
        body: String(row.body),
        createdAt: String(row.created_at),
      });
      messagesByApplication.set(key, list);
    }
  }

  // The exact CGPA is never collected (the form asks Yes/No only), so
  // strip the legacy numeric column from every row — reviewers included.
  // deleted_at is stripped too: every listed row has it null.
  const applications = (data ?? []).map((row) => {
    const { cgpa: _cgpa, deleted_at: _deletedAt, ...withoutCgpa } = row;
    const history = earlierHistory(row);
    const messages = messagesByApplication.get(row.id) ?? [];
    if (isReviewer) return { ...withoutCgpa, history, messages };
    const { phone: _phone, referee_name: _refereeName, referee_email: _refereeEmail, ...rest } = withoutCgpa;
    return { ...rest, history, messages };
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
