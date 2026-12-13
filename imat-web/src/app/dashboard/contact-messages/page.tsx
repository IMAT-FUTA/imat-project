import { redirect } from "next/navigation";
import { Suspense } from "react";
import { Mail } from "lucide-react";
import { createSupabaseClient } from "@/lib/supabase/server";
import { Breadcrumbs } from "@/components/layout/Breadcrumbs";
import ContactMessagesList, { type ContactMessageRow } from "./ContactMessagesList";
import { SkListRows } from "@/components/ui/skeleton";

export const dynamic = "force-dynamic";

export default async function DashboardContactMessagesPage() {
  const supabase = await createSupabaseClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login");
  }

  const { data: profile } = await supabase
    .from("users")
    .select("role")
    .eq("id", user.id)
    .single();

  if (!profile) {
    redirect("/dashboard");
  }

  const isOwner = profile.role === "owner";
  const canReply = profile.role === "owner" || profile.role === "admin";

  const { data, error } = await supabase
    .from("contact_messages")
    .select(
      "id, name, email, purpose, subject, message, is_read, is_resolved, reply_text, replied_at, replied_by, resolved_at, resolved_by, created_at",
    )
    .order("created_at", { ascending: false });

  if (error) {
    console.warn("Failed to load contact messages.", error);
  }

  const messages = (data ?? []) as unknown as ContactMessageRow[];

  // Resolve the names of whoever replied / resolved each message.
  const peopleIds = [
    ...new Set(
      messages
        .flatMap((message) => [message.replied_by, message.resolved_by])
        .filter((id): id is string => Boolean(id)),
    ),
  ];
  const peopleNames: Record<string, string> = {};
  if (peopleIds.length > 0) {
    const { data: people } = await supabase
      .from("users")
      .select("id, full_name")
      .in("id", peopleIds);
    for (const person of (people ?? []) as { id: string; full_name: string }[]) {
      peopleNames[person.id] = person.full_name;
    }
  }
  for (const message of messages) {
    message.replied_by_name = message.replied_by ? (peopleNames[message.replied_by] ?? null) : null;
    message.resolved_by_name = message.resolved_by
      ? (peopleNames[message.resolved_by] ?? null)
      : null;
  }

  const unreadCount = messages.filter((message) => !message.is_read).length;

  return (
    <div className="mx-auto max-w-6xl animate-in fade-in duration-500 px-4 pb-16 pt-4 sm:px-6 sm:pt-6">
      <Breadcrumbs className="mb-3 sm:mb-8" />

      <div className="mb-3 sm:mb-8">
        <div className="inline-flex items-center gap-2 rounded-full border border-primary/20 bg-primary/10 px-3 py-1 text-xs font-mono uppercase tracking-wider text-primary mb-4">
          <Mail size={14} /> Contact Inbox
        </div>
        <h1 className="text-2xl md:text-3xl font-bold text-textDefault mb-2">Contact messages</h1>
        <p className="hidden text-text2 max-w-2xl sm:block">
          Messages sent through the public contact form.{" "}
          {messages.length > 0
            ? `${messages.length} message${messages.length === 1 ? "" : "s"} received${unreadCount > 0 ? `, ${unreadCount} unread` : ", all read"}.`
            : "Nothing here yet."}
        </p>
      </div>

      {error ? (
        <div className="glass-panel rounded-xl border border-soft p-8 text-center text-text3">
          Could not load contact messages. Please try again later.
        </div>
      ) : (
        <Suspense fallback={<SkListRows count={5} />}>
          <ContactMessagesList messages={messages} isOwner={isOwner} canReply={canReply} />
        </Suspense>
      )}
    </div>
  );
}
