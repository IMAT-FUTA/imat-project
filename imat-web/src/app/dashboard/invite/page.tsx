"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { createSupabaseClient } from "@/lib/supabase/client";
import { toast } from "react-hot-toast";
import { Loader2, MailPlus } from "lucide-react";
import { Breadcrumbs } from "@/components/layout/Breadcrumbs";
import { ROLE_DESCRIPTIONS, ROLE_LABELS, canAssignRole } from "@/lib/roleHierarchy";
import { sanitizePlainText } from "@/lib/inputSanitizer";
import DraftResumeBanner from "@/components/ui/DraftResumeBanner";
import { useFormDraft } from "@/lib/drafts";

// Roles that can be assigned through an invite. "applicant" is not
// assignable: an invited person becomes a member with a working role.
const INVITABLE_ROLES = Object.keys(ROLE_LABELS).filter(
  (role) => role !== "applicant"
);

// Autosave draft (retention audit TOP 5 #2): name + email (+ role) are saved
// to localStorage as typed and offered back with a Resume banner — never
// applied silently, cleared only when the invite is sent.
type InviteDraft = {
  name: string;
  email: string;
  role: string;
};

const INVITE_DRAFT_KEY = "imat_draft_invite";

const isInviteDraftNonEmpty = (d: InviteDraft) =>
  d.name.trim().length > 0 || d.email.trim().length > 0;

export default function InviteMemberPage() {
  const supabase = useMemo(() => createSupabaseClient(), []);
  const [callerRole, setCallerRole] = useState<string | null>(null);
  const [roleLoading, setRoleLoading] = useState(true);

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState("field_officer");
  const [saving, setSaving] = useState(false);
  const [manualLink, setManualLink] = useState<string | null>(null);
  const [linkCopied, setLinkCopied] = useState(false);
  const [history, setHistory] = useState<{ id: string; recipient: string; status: string; created_at: string }[]>([]);
  // Member status per invited email (active = joined and set a password).
  const [joinedByEmail, setJoinedByEmail] = useState<Record<string, string>>({});
  const [resendingEmail, setResendingEmail] = useState<string | null>(null);

  const draftValue = useMemo<InviteDraft>(
    () => ({ name, email, role }),
    [name, email, role],
  );
  const { pendingDraft, resumeDraft, discardDraft, clearDraft } = useFormDraft(
    INVITE_DRAFT_KEY,
    draftValue,
    isInviteDraftNonEmpty,
  );

  const resumeSavedDraft = () => {
    const data = resumeDraft();
    if (!data) return;
    setName(data.name);
    setEmail(data.email);
    if (data.role) setRole(data.role);
    toast.success("Draft restored.");
  };

  useEffect(() => {
    const loadRole = async () => {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (!session) {
        setRoleLoading(false);
        return;
      }
      const { data } = await supabase
        .from("users")
        .select("role")
        .eq("id", session.user.id)
        .single();
      if (data) setCallerRole(data.role);
      setRoleLoading(false);
    };
    void loadRole();
  }, [supabase]);

  // Recent direct invites, from the mail log — so a sent invite is
  // checkable (recipient, date, sent/failed) instead of only a toast.
  // Each row also carries whether the person has joined (active member)
  // or still has not set a password, with a Resend for the latter.
  useEffect(() => {
    if (!callerRole || !["owner", "admin"].includes(callerRole)) return;
    const loadHistory = async () => {
      const { data } = await supabase
        .from("email_logs")
        .select("id, recipient, status, created_at")
        .eq("type", "invite")
        .order("created_at", { ascending: false })
        .limit(10);
      if (!data) return;
      setHistory(data);
      const recipients = [...new Set(data.map((row) => row.recipient))];
      if (recipients.length > 0) {
        const { data: usersData } = await supabase
          .from("users")
          .select("email, status")
          .in("email", recipients);
        const map: Record<string, string> = {};
        for (const user of (usersData ?? []) as Array<{ email: string; status: string }>) {
          map[user.email.toLowerCase()] = user.status;
        }
        setJoinedByEmail(map);
      }
    };
    void loadHistory();
  }, [callerRole, supabase, saving]);

  const handleResendInvite = async (recipient: string) => {
    setResendingEmail(recipient);
    try {
      const res = await fetch("/api/auth/resend-invite", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: recipient }),
      });
      if (!res.ok) throw new Error("Could not resend the invite.");
      toast.success(`Invite resent to ${recipient}.`);
    } catch {
      toast.error("Could not resend the invite.");
    } finally {
      setResendingEmail(null);
    }
  };

  const assignableRoles = INVITABLE_ROLES.filter((r) =>
    canAssignRole(callerRole, r)
  );

  useEffect(() => {
    if (assignableRoles.length > 0 && !assignableRoles.includes(role)) {
      setRole(assignableRoles[0]);
    }
    // Only re-pick when the assignable list first loads.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [callerRole]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const safeName = sanitizePlainText(name, 120);
    const safeEmail = email.trim().toLowerCase();
    if (!safeName) {
      toast.error("Enter the person's full name.");
      return;
    }
    if (!safeEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(safeEmail)) {
      toast.error("Enter a valid email address.");
      return;
    }
    if (!role) {
      toast.error("Choose a role for this person.");
      return;
    }

    setSaving(true);
    setManualLink(null);
    try {
      const res = await fetch("/api/members/invite", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: safeName, email: safeEmail, role }),
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok || !payload.ok) {
        toast.error(payload.error ?? "Could not send the invite.");
        setSaving(false);
        return;
      }
      if (payload.emailError) {
        toast.error(
          `${safeName} was added as a member, but the invite email failed: ${payload.emailError}`
        );
        if (payload.inviteLink) setManualLink(payload.inviteLink);
      } else {
        toast.success(`Invite sent to ${safeEmail}.`);
      }
      clearDraft();
      setName("");
      setEmail("");
      // Keep the role just chosen, so repeat invites do not need re-picking.
    } catch {
      toast.error("Could not send the invite.");
    }
    setSaving(false);
  };

  const copyLink = async () => {
    if (!manualLink) return;
    try {
      await navigator.clipboard.writeText(manualLink);
      setLinkCopied(true);
      toast.success("Invite link copied.");
    } catch {
      toast.error("Could not copy the link.");
    }
  };

  if (roleLoading) {
    return (
      <div className="mx-auto max-w-2xl animate-in fade-in duration-500 pb-20">
        <Breadcrumbs className="mb-8" />
        <div className="glass-panel rounded-xl p-8 text-center text-text3">
          <Loader2 size={20} className="mx-auto mb-3 animate-spin" />
          Loading...
        </div>
      </div>
    );
  }

  if (!callerRole || !["owner", "admin"].includes(callerRole)) {
    return (
      <div className="mx-auto max-w-2xl animate-in fade-in duration-500 pb-20">
        <Breadcrumbs className="mb-8" />
        <div className="glass-panel rounded-xl p-8 text-center">
          <h1 className="text-xl font-bold text-textDefault">Access denied</h1>
          <p className="mt-2 text-sm text-text2">
            Only the owner and admins can invite members directly.
          </p>
          <a href="/dashboard" className="mt-4 inline-block rounded-lg border border-primary bg-primary/10 px-4 py-2 text-sm font-semibold text-primary hover:bg-primary/15">
            Back to the dashboard
          </a>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-2xl animate-in fade-in duration-500 pb-20">
      <Breadcrumbs className="mb-8" />

      <div className="mb-8">
        <h1 className="text-3xl font-bold text-textDefault flex items-center gap-3">
          <MailPlus className="text-primary" /> Invite Member
        </h1>
        <p className="text-text2 mt-2">
          Invite someone straight into IMAT — no application form. They get
          the acceptance email with a link to set their password (valid for
          24 hours), then they log in. They fill in their phone number and
          level on their profile afterwards.
        </p>
      </div>

      <form onSubmit={handleSubmit} className="space-y-6 bg-bg2 border border-soft rounded-xl p-6 md:p-10">
        {pendingDraft && (
          <DraftResumeBanner
            savedAt={pendingDraft.savedAt}
            onResume={resumeSavedDraft}
            onDiscard={discardDraft}
          />
        )}
        <div>
          <label htmlFor="invite-name" className="block font-bold text-textDefault mb-2 uppercase tracking-wide font-mono text-xs">Full name</label>
          <input
            id="invite-name"
            required
            type="text"
            maxLength={120}
            placeholder="e.g. Adaeze Okonkwo"
            className="w-full p-4 bg-bg border border-soft rounded-lg focus:border-primary focus:outline-none text-textDefault placeholder-text3 transition-colors"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </div>

        <div>
          <label htmlFor="invite-email" className="block font-bold text-textDefault mb-2 uppercase tracking-wide font-mono text-xs">Email address</label>
          <input
            id="invite-email"
            required
            type="email"
            maxLength={254}
            placeholder="e.g. adaeze@example.com"
            className="w-full p-4 bg-bg border border-soft rounded-lg focus:border-primary focus:outline-none text-textDefault placeholder-text3 transition-colors"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </div>

        <div>
          <label htmlFor="invite-role" className="block font-bold text-textDefault mb-2 uppercase tracking-wide font-mono text-xs">Role</label>
          <select
            id="invite-role"
            required
            className="w-full p-4 bg-bg border border-soft rounded-lg focus:border-primary focus:outline-none text-textDefault transition-colors"
            value={role}
            onChange={(e) => setRole(e.target.value)}
          >
            {assignableRoles.map((r) => (
              <option key={r} value={r}>
                {ROLE_LABELS[r]}
              </option>
            ))}
          </select>
          {role && ROLE_DESCRIPTIONS[role] && (
            <p className="mt-1 text-xs text-text3">{ROLE_DESCRIPTIONS[role]}</p>
          )}
        </div>

        <button
          type="submit"
          disabled={saving}
          className="w-full py-4 bg-primary hover:brightness-110 text-white font-bold rounded-lg transition-all flex items-center justify-center gap-2 transform active:scale-[0.99] disabled:opacity-70 disabled:cursor-not-allowed"
        >
          {saving ? <span className="animate-pulse">Sending invite...</span> : "Send Invite"}
        </button>
      </form>

      {history.length > 0 && (
        <div className="mt-8 rounded-xl border border-soft bg-bg2 p-6">
          <h2 className="text-sm font-bold uppercase tracking-wider text-textDefault">Recent invites</h2>
          <ul className="mt-3 divide-y divide-borderDark/50">
            {history.map((row) => {
              const joined = joinedByEmail[row.recipient.toLowerCase()] === "active";
              return (
                <li key={row.id} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-2 text-sm">
                  <span className="min-w-0 break-all text-textDefault">{row.recipient}</span>
                  <span className="flex items-center gap-3 text-xs text-text3">
                    <span className={row.status === "sent" ? "text-success" : "text-danger"}>
                      {row.status === "sent" ? "Sent" : "Failed"}
                    </span>
                    {joined ? (
                      <Link
                        href={`/dashboard/directory?q=${encodeURIComponent(row.recipient)}`}
                        className="font-semibold text-success hover:underline"
                      >
                        Joined →
                      </Link>
                    ) : (
                      <>
                        <span className="text-warning">Sent — password not set yet</span>
                        <button
                          type="button"
                          disabled={resendingEmail === row.recipient}
                          onClick={() => void handleResendInvite(row.recipient)}
                          className="font-semibold text-primary hover:underline disabled:opacity-50"
                        >
                          {resendingEmail === row.recipient ? "Resending…" : "Resend"}
                        </button>
                      </>
                    )}
                    <span>{new Date(row.created_at).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}</span>
                  </span>
                </li>
              );
            })}
          </ul>
          <p className="mt-2 text-xs text-text3">Only direct invites appear here. Accepted applications are in the mail log under Acceptance.</p>
        </div>
      )}

      {manualLink && (
        <div className="mt-6 rounded-xl border border-warning/40 bg-warning/10 p-5">
          <p className="text-sm font-bold text-textDefault">
            The email did not go out — send this link to the person yourself:
          </p>
          <p className="mt-2 text-sm text-text2 break-all">{manualLink}</p>
          <button
            type="button"
            onClick={() => void copyLink()}
            className="mt-3 rounded-lg bg-primary px-4 py-2 text-sm font-bold text-white transition-colors hover:brightness-110"
          >
            {linkCopied ? "Copied" : "Copy invite link"}
          </button>
        </div>
      )}
    </div>
  );
}
