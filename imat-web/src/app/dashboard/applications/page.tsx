"use client";

import { Suspense, useEffect, useMemo, useState } from "react";
import { createSupabaseClient } from "@/lib/supabase/client";
import { toast } from "react-hot-toast";
import { Breadcrumbs } from "@/components/layout/Breadcrumbs";
import { ArrowRight, CheckCircle2, ChevronDown, ChevronsDownUp, ChevronsUpDown, Clock, Download, Eye, Link2, Search, Trash2, X, XCircle } from "lucide-react";
import { ROLE_DESCRIPTIONS, ROLE_LABELS } from "@/lib/roleHierarchy";
import FilterChips from "@/components/list/FilterChips";
import MobileFilterPanel from "@/components/ui/MobileFilterPanel";
import EmptyState from "@/components/ui/EmptyState";
import ConfirmDialog from "@/components/ui/ConfirmDialog";
import DraftResumeBanner from "@/components/ui/DraftResumeBanner";
import { useFormDraft } from "@/lib/drafts";
import { useListUrlState } from "@/lib/useListUrlState";
import { DashboardListSkeleton } from "@/components/ui/skeleton";

// Autosave draft (retention audit TOP 5 #2): a reviewer's role + notes are
// saved per application as typed and offered back with a Resume banner —
// never applied silently, cleared only when a decision is made. A note is
// the draft content; a role pick on its own is one tap to redo.
type ReviewDraft = {
  role: string;
  notes: string;
};

// Only the owner and admins may accept/reject applications or download
// the CSV. Every logged-in member may view the list and the details.
const REVIEWER_ROLES = ["owner", "admin"];

// Roles a reviewer may assign on accept. Owner/admin are reserved for owners.
const BASE_ASSIGNABLE_ROLES = [
  "president",
  "vice_president",
  "documentation_officer",
  "field_officer",
  "advocacy_officer",
  "technical_officer",
  "faculty_advisor",
  "works_dept",
  "secretary",
  "financial_secretary",
  "hse_officer",
  "member",
];
const OWNER_ASSIGNABLE_ROLES = ["owner", "admin", ...BASE_ASSIGNABLE_ROLES];

const ROLE_LABELS_WITH_OWNER: Record<string, string> = {
  ...ROLE_LABELS,
  owner: "Owner",
};

const STATUS_STYLES: Record<string, string> = {
  submitted: "bg-warning/10 text-warning border-warning/20",
  under_review: "bg-primary/10 text-primary border-primary/20",
  accepted: "bg-success/10 text-success border-success/20",
  waitlisted: "bg-accent/10 text-accent border-accent/20",
  rejected: "bg-danger/10 text-danger border-danger/20",
};

type Application = {
  id: string;
  applicant_name: string;
  email: string;
  matric_no: string | null;
  level: number | null;
  department: string | null;
  cgpa_above_3: boolean | null;
  phone: string | null;
  gender: string | null;
  leadership: string | null;
  working_groups: string[] | null;
  skills: string[] | null;
  time_commitment: string | null;
  referee_name: string | null;
  referee_email: string | null;
  role_preference_1: string;
  role_preference_2: string | null;
  role_preference_3: string | null;
  motivation_statement: string | null;
  status: string;
  review_notes: string | null;
  reviewed_by: string | null;
  cycle_id: string | null;
  created_at: string;
  // Earlier applications for the same email, from the list API — status
  // and date only, including cards removed from the queue.
  history?: Array<{ status: string; submittedAt: string }>;
  // Messages from the applicant about this application, from the list
  // API — today only waitlist move-up requests, oldest first.
  messages?: Array<{ id: string; kind: string; body: string; createdAt: string }>;
};

export default function ApplicationsPage() {
  return (
    <Suspense fallback={<DashboardListSkeleton />}>
      <ApplicationsContent />
    </Suspense>
  );
}

function ApplicationsContent() {
  const [applications, setApplications] = useState<Application[]>([]);
  // Prior membership by lowercased applicant email (from the API):
  // "Previously a member" on the history badge for re-applications.
  const [priorMembers, setPriorMembers] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [callerRole, setCallerRole] = useState<string | null>(null);
  const [reviewingId, setReviewingId] = useState<string | null>(null);
  const [selectedRole, setSelectedRole] = useState("");
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  // Cards start collapsed so a long list is easy to scan.
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());
  // Search + status + sort live in the URL (?q=&status=&sort=) so Back,
  // refresh, and a shared link restore the list. The from/to dates stay
  // local — they only scope the CSV export, not the list.
  // ?application=<id> deep-links one card (auto-expanded + scrolled to);
  // ?cycle=<id> is the intake page's "applications in this cycle" link.
  const [urlFilters, updateUrlFilters] = useListUrlState(
    { q: "", status: "all", sort: "pending-first", application: "", cycle: "all" },
    {
      allowed: {
        status: ["all", "submitted", "under_review", "accepted", "waitlisted", "rejected"],
        sort: ["pending-first", "newest", "oldest"],
      },
    },
  );
  const activeStatus = urlFilters.status;
  const setActiveStatus = (value: string) => updateUrlFilters({ status: value });
  const query = urlFilters.q;
  const setQuery = (value: string) => updateUrlFilters({ q: value });
  const sortMode = urlFilters.sort as "pending-first" | "newest" | "oldest";
  const setSortMode = (value: "pending-first" | "newest" | "oldest") => updateUrlFilters({ sort: value });
  const activeCycle = urlFilters.cycle;
  const [cycles, setCycles] = useState<Array<{ id: string; name: string }>>([]);
  const activeCycleName = cycles.find((cycle) => cycle.id === activeCycle)?.name ?? null;
  const [callerEmail, setCallerEmail] = useState<string | null>(null);
  // After a decision, the banner offers the next still-waiting application
  // so the reviewer keeps moving down the queue.
  const [nextPending, setNextPending] = useState<{ decidedName: string; next: Application | null } | null>(null);
  const [roleDefaultNote, setRoleDefaultNote] = useState<string | null>(null);
  const [confirmDecision, setConfirmDecision] = useState<"accept" | "reject" | "waitlist" | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<Application | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  // The review draft follows the open panel: the key changes with
  // reviewingId, so each application keeps its own notes.
  const reviewDraftValue = useMemo<ReviewDraft>(
    () => ({ role: selectedRole, notes }),
    [selectedRole, notes],
  );
  const {
    pendingDraft: pendingReviewDraft,
    resumeDraft: resumeReviewDraft,
    discardDraft: discardReviewDraft,
    clearDraft: clearReviewDraft,
  } = useFormDraft(
    reviewingId ? `imat_draft_app_review_${reviewingId}` : "imat_draft_app_review_none",
    reviewDraftValue,
    (d) => d.notes.trim().length > 0,
  );

  const resumeSavedReviewDraft = () => {
    const data = resumeReviewDraft();
    if (!data) return;
    if (data.role && assignableRoles.includes(data.role)) setSelectedRole(data.role);
    setNotes(data.notes);
    toast.success("Draft restored.");
  };

  const supabase = useMemo(() => createSupabaseClient(), []);

  // Search first, then status — chip counts reflect the current search.
  const searched = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return applications;
    return applications.filter(
      (app) =>
        app.applicant_name.toLowerCase().includes(q) ||
        app.email.toLowerCase().includes(q) ||
        (app.matric_no ?? "").toLowerCase().includes(q) ||
        (app.department ?? "").toLowerCase().includes(q) ||
        [app.role_preference_1, app.role_preference_2, app.role_preference_3]
          .filter(Boolean)
          .join(" ")
          .toLowerCase()
          .includes(q),
    );
  }, [applications, query]);

  const statusCounts = useMemo(() => {
    const counts: Record<string, number> = {
      all: searched.length,
      submitted: 0,
      under_review: 0,
      accepted: 0,
      waitlisted: 0,
      rejected: 0,
    };
    for (const app of searched) {
      if (counts[app.status] !== undefined) counts[app.status] += 1;
    }
    return counts;
  }, [searched]);

  const visibleApplications = useMemo(() => {
    const filtered =
      activeStatus === "all"
        ? searched
        : searched.filter((app) => app.status === activeStatus);
    const cycleFiltered =
      activeCycle === "all" ? filtered : filtered.filter((app) => app.cycle_id === activeCycle);
    // Default order: still waiting first, then newest. The sort control
    // below switches between this, plain newest, and oldest.
    return [...cycleFiltered].sort((a, b) => {
      if (sortMode === "newest") return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
      if (sortMode === "oldest") return new Date(a.created_at).getTime() - new Date(b.created_at).getTime();
      const aPending = a.status === "submitted" ? 0 : 1;
      const bPending = b.status === "submitted" ? 0 : 1;
      if (aPending !== bPending) return aPending - bPending;
      return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
    });
  }, [searched, activeStatus, sortMode, activeCycle]);

  // Re-application history comes from the list API: each card carries
  // its earlier applications for the same email, including cards
  // removed from the queue — so deleting a card never erases the
  // applicant's history. See `earlier` in the card render below.

  // How many filters are currently active — shown as a badge on the
  // mobile Filters button so an open filter state is never invisible.
  const activeFilterCount =
    (activeStatus !== "all" ? 1 : 0) +
    (query.trim() ? 1 : 0) +
    (sortMode !== "pending-first" ? 1 : 0) +
    (fromDate ? 1 : 0) +
    (toDate ? 1 : 0) +
    (activeCycle !== "all" ? 1 : 0);

  useEffect(() => {
    const fetchData = async () => {
      const {
        data: { session },
      } = await supabase.auth.getSession();

      if (session) {
        setCallerEmail(session.user.email ?? null);
        const { data } = await supabase
          .from("users")
          .select("role")
          .eq("id", session.user.id)
          .single();
        if (data) setCallerRole(data.role);
      }

      // Intake cycle names for the ?cycle= chip (the intake page links here).
      const cycleRes = await fetch("/api/intake-cycles");
      const cyclePayload = await cycleRes.json().catch(() => ({}));
      if (cycleRes.ok && cyclePayload.cycles) {
        setCycles(cyclePayload.cycles as Array<{ id: string; name: string }>);
      }

      // The list comes from the API: the applications RLS policies only
      // let reviewers read all rows, so regular members would see nothing
      // through the browser client. The API serves every signed-in member.
      const res = await fetch("/api/applications");
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(payload.error || "Could not load applications.");
      } else if (payload.applications) {
        setApplications(payload.applications as Application[]);
        setPriorMembers((payload.priorMembers ?? {}) as Record<string, string>);
      }
      setLoading(false);
    };

    fetchData();
  }, [supabase]);

  // Deep link: ?application=<id> expands that card and scrolls to it
  // once the list has loaded.
  const deepLinkedId = urlFilters.application;
  useEffect(() => {
    if (loading || !deepLinkedId) return;
    const target = applications.find((app) => app.id === deepLinkedId);
    if (!target) return;
    setExpandedIds((current) => new Set(current).add(target.id));
    document.getElementById(`application-${target.id}`)?.scrollIntoView({ block: "start" });
  }, [loading, deepLinkedId, applications]);

  // The member's own application, if they applied: shown as a banner so
  // they see their status without hunting through the list.
  const ownApplication = useMemo(
    () =>
      callerEmail
        ? (applications.find((app) => app.email.toLowerCase() === callerEmail.toLowerCase()) ?? null)
        : null,
    [applications, callerEmail],
  );
  const ownStatusWords = (status: string) => {
    switch (status) {
      case "submitted":
        return "Submitted — waiting for review.";
      case "under_review":
        return "Under review — the board is looking at it now.";
      case "accepted":
        return "Accepted — check your email for the invite link (valid 24 hours).";
      case "waitlisted":
        return "Waitlisted — the board will contact you if a place opens up.";
      case "rejected":
        return "Not accepted.";
      default:
        return status;
    }
  };

  const scrollToApplication = (app: Application) => {
    setExpandedIds((current) => new Set(current).add(app.id));
    requestAnimationFrame(() => {
      document.getElementById(`application-${app.id}`)?.scrollIntoView({ block: "start" });
    });
  };

  const openNextPending = () => {
    const next = visibleApplications.find(
      (app) => app.status === "submitted" || app.status === "under_review",
    );
    if (!next) {
      toast.success("Nothing is waiting for review.");
      return;
    }
    updateUrlFilters({ application: next.id });
    scrollToApplication(next);
    openReview(next);
  };

  const canReview = callerRole !== null && REVIEWER_ROLES.includes(callerRole);
  const assignableRoles =
    callerRole === "owner" ? OWNER_ASSIGNABLE_ROLES : BASE_ASSIGNABLE_ROLES;

  const toggleExpanded = (id: string) => {
    setExpandedIds((current) => {
      const next = new Set(current);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const expandAll = () => {
    setExpandedIds(new Set(visibleApplications.map((app) => app.id)));
  };

  const collapseAll = () => {
    setExpandedIds(new Set());
  };

  const handleDownloadCsv = async () => {
    if (fromDate && toDate && fromDate > toDate) {
      toast.error("The 'from' date must be on or before the 'to' date.");
      return;
    }
    setDownloading(true);
    try {
      const params = new URLSearchParams();
      if (fromDate) params.set("from", fromDate);
      if (toDate) params.set("to", toDate);
      const query = params.toString();
      const res = await fetch(
        `/api/applications/export${query ? `?${query}` : ""}`
      );
      if (!res.ok) {
        const payload = await res.json().catch(() => ({}));
        throw new Error(payload.error || "Could not download the CSV.");
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download =
        res.headers
          .get("Content-Disposition")
          ?.match(/filename="([^"]+)"/)?.[1] ?? "imat-applications.csv";
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      toast.success("Applications CSV downloaded.");
    } catch (error) {
      toast.error((error as Error).message || "Could not download the CSV.");
    } finally {
      setDownloading(false);
    }
  };

  const openReview = (app: Application) => {
    const preferred = app.role_preference_1;
    if (assignableRoles.includes(preferred)) {
      setSelectedRole(preferred);
      setRoleDefaultNote(null);
    } else {
      // Do not silently assign a different role than the one they asked
      // for — say so in the panel.
      setSelectedRole(assignableRoles[0]);
      setRoleDefaultNote(
        `Their 1st choice was ${ROLE_LABELS_WITH_OWNER[preferred] ?? preferred.replace(/_/g, " ")}, which you cannot assign. Defaulting to ${ROLE_LABELS_WITH_OWNER[assignableRoles[0]] ?? assignableRoles[0]} — pick another role if needed.`
      );
    }
    setNotes("");
    setReviewingId(app.id);
  };

  const offerNextPending = (decided: Application) => {
    const next = visibleApplications.find(
      (item) => item.id !== decided.id && (item.status === "submitted" || item.status === "under_review"),
    );
    setNextPending({ decidedName: decided.applicant_name, next: next ?? null });
  };

  const handleDecision = async (app: Application, decision: "accept" | "reject" | "waitlist") => {
    if (decision === "accept" && !selectedRole) {
      toast.error("Choose a role for this applicant first.");
      return;
    }

    setSubmitting(true);
    try {
      if (decision === "waitlist") {
        const res = await fetch(`/api/applications/${app.id}/waitlist`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ notes: notes.trim() }),
        });
        const payload = await res.json().catch(() => ({}));

        if (!res.ok) {
          throw new Error(payload.error || "Could not waitlist this application.");
        }

        toast.success(`${app.applicant_name} was waitlisted. They can still be accepted or rejected later.`);
        setApplications((current) =>
          current.map((item) =>
            item.id === app.id ? { ...item, status: "waitlisted" } : item
          )
        );
        clearReviewDraft();
        setReviewingId(null);
        offerNextPending(app);
        return;
      }

      const body =
        decision === "accept"
          ? { role: selectedRole, notes: notes.trim() }
          : { notes: notes.trim() };

      const res = await fetch(`/api/applications/${app.id}/${decision}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const payload = await res.json().catch(() => ({}));

      if (!res.ok) {
        throw new Error(payload.error || `Could not ${decision} this application.`);
      }

      // A failed acceptance email must never be silent: the accept API
      // returns emailError (and inviteLink, when one was generated) even
      // on success, so surface it here instead of only a success toast.
      if (decision === "accept" && payload.emailError) {
        toast.error(
          `${app.applicant_name} was accepted, but the invite email failed: ${payload.emailError}` +
            (payload.inviteLink
              ? " The invite link was still generated, so you can copy it manually and send it to the applicant."
              : "")
        );
      } else {
        toast.success(
          decision === "accept"
            ? `${app.applicant_name} accepted as ${ROLE_LABELS_WITH_OWNER[selectedRole] ?? selectedRole}.`
            : `${app.applicant_name}'s application was rejected.`
        );
      }
      setApplications((current) =>
        current.map((item) =>
          item.id === app.id
            ? { ...item, status: decision === "accept" ? "accepted" : "rejected" }
            : item
        )
      );
      clearReviewDraft();
      setReviewingId(null);
      offerNextPending(app);
    } catch (error) {
      toast.error((error as Error).message || "Something went wrong. Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleUnderReview = async (app: Application) => {
    setSubmitting(true);
    try {
      const res = await fetch(`/api/applications/${app.id}/under-review`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ notes: notes.trim() }),
      });
      const payload = await res.json().catch(() => ({}));

      if (!res.ok) {
        throw new Error(payload.error || "Could not mark this application under review.");
      }

      toast.success(`${app.applicant_name} marked as under review.`);
      setApplications((current) =>
        current.map((item) =>
          item.id === app.id ? { ...item, status: "under_review" } : item
        )
      );
      clearReviewDraft();
      setReviewingId(null);
      offerNextPending(app);
    } catch (error) {
      toast.error((error as Error).message || "Something went wrong. Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (app: Application) => {
    setDeletingId(app.id);
    try {
      const res = await fetch(`/api/applications/${app.id}`, { method: "DELETE" });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(payload.error || "Could not delete this application.");
      }
      toast.success(`${app.applicant_name}'s application was deleted.`);
      setApplications((current) => current.filter((item) => item.id !== app.id));
      setExpandedIds((current) => {
        const next = new Set(current);
        next.delete(app.id);
        return next;
      });
      if (reviewingId === app.id) setReviewingId(null);
      setNextPending((current) =>
        current && current.next?.id === app.id ? { ...current, next: null } : current
      );
    } catch (error) {
      toast.error((error as Error).message || "Something went wrong. Please try again.");
    } finally {
      setDeletingId(null);
    }
  };

  const formatDate = (value: string) =>
    new Date(value).toLocaleDateString(undefined, {
      year: "numeric",
      month: "short",
      day: "numeric",
    });

  if (loading) {
    return <DashboardListSkeleton />;
  }

  return (
    <div className="mx-auto max-w-6xl animate-in fade-in duration-500 px-4 py-4 sm:px-6 sm:py-6">
      <Breadcrumbs className="mb-3 sm:mb-8" />

      <div className="mb-3 sm:mb-8">
        <h1 className="text-2xl md:text-3xl font-bold text-textDefault mb-2">
          Membership Applications
        </h1>
        <p className="hidden text-text2 sm:block">
          {canReview
            ? "Review submitted applications, mark one under review, assign a role on accept, or reject with a note."
            : "View membership applications. Only the owner and admins can accept or reject."}
        </p>
      </div>

      {ownApplication && (
        <div className="mb-6 rounded-xl border border-primary/30 bg-primary/10 p-4">
          <p className="text-sm font-bold text-textDefault">Your application</p>
          <p className="mt-1 text-sm text-text2">
            {ownApplication.applicant_name} — {ownStatusWords(ownApplication.status)}
          </p>
          <button
            type="button"
            onClick={() => {
              updateUrlFilters({ application: ownApplication.id });
              scrollToApplication(ownApplication);
            }}
            className="mt-2 text-sm font-semibold text-primary hover:underline"
          >
            View your application →
          </button>
        </div>
      )}

      {activeCycle !== "all" && (
        <div className="mb-4 flex items-center gap-2 text-sm">
          <span className="rounded-full border border-primary/30 bg-primary/10 px-3 py-1 text-xs font-semibold text-primary">
            Intake cycle: {activeCycleName ?? activeCycle}
          </span>
          <button type="button" onClick={() => updateUrlFilters({ cycle: "all" })} className="text-xs font-semibold text-primary hover:underline">
            Clear
          </button>
        </div>
      )}

      {nextPending && (
        <div className="mb-4 flex flex-wrap items-center gap-3 rounded-xl border border-soft bg-bg2 p-4">
          <p className="flex-1 text-sm text-text2">
            <span className="font-bold text-textDefault">{nextPending.decidedName}</span> decided.{" "}
            {nextPending.next ? (
              <>Next up: <span className="font-semibold text-textDefault">{nextPending.next.applicant_name}</span>.</>
            ) : (
              "No more applications are waiting for review."
            )}
          </p>
          {nextPending.next && (
            <button
              type="button"
              onClick={() => {
                const next = nextPending.next;
                if (!next) return;
                setNextPending(null);
                updateUrlFilters({ application: next.id });
                scrollToApplication(next);
                openReview(next);
              }}
              className="inline-flex items-center gap-2 rounded-lg bg-primary px-3 py-2 text-sm font-semibold text-white hover:brightness-110 transition-colors"
              aria-label={`Review next: ${nextPending.next.applicant_name}`}
              title="Review next"
            >
              <ArrowRight size={15} />
              <span>Review next</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setNextPending(null)}
            className="text-sm font-semibold text-text3 hover:text-textDefault"
          >
            Dismiss
          </button>
        </div>
      )}

      {applications.length === 0 ? (
        <EmptyState
          title="No applications yet"
          body="New applications appear here once someone applies through the public form. Share the apply link to invite people in."
          action={
            <a href="/apply" className="inline-block rounded-lg border border-primary bg-primary/10 px-4 py-2 text-sm font-semibold text-primary hover:bg-primary/15">
              Open the application form
            </a>
          }
        />
      ) : (
        <>
          <MobileFilterPanel
            badge={activeFilterCount}
            summary={
              <span className="text-xs font-normal text-text3">
                {visibleApplications.length} shown
              </span>
            }
          >
          <div className="mb-4">
            <FilterChips
              chips={[
                { id: "all", label: "All", count: statusCounts.all },
                { id: "submitted", label: "Submitted", count: statusCounts.submitted },
                { id: "under_review", label: "Under Review", count: statusCounts.under_review },
                { id: "accepted", label: "Accepted", count: statusCounts.accepted },
                { id: "waitlisted", label: "Waitlisted", count: statusCounts.waitlisted },
                { id: "rejected", label: "Rejected", count: statusCounts.rejected },
              ]}
              activeId={activeStatus}
              onChange={setActiveStatus}
              ariaLabel="Filter applications by status"
            />
          </div>
          <div className="relative mb-4">
            <Search
              size={16}
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-text3"
            />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search by name, email, matric, department or role…"
              aria-label="Search by name, email, matric, department or role"
              className="w-full rounded-lg border border-soft bg-bg p-3 pl-9 text-textDefault placeholder-text3 focus:border-primary focus:outline-none"
            />
          </div>

          {visibleApplications.length === 0 ? (
            <EmptyState
              title="No applications match these filters"
              body="Try a different search or status."
            />
          ) : (
          <>
          <div className="mb-4 flex flex-wrap items-center gap-2">
            {canReview && (
              <>
                <label className="flex w-full items-center gap-2 text-xs font-bold text-text2 sm:w-auto">
                  From
                  <input
                    type="date"
                    value={fromDate}
                    onChange={(e) => setFromDate(e.target.value)}
                    className="min-w-0 flex-1 rounded-lg border border-borderDark bg-surfaceStrong px-2 py-1.5 text-sm text-textDefault transition-colors focus:border-primary focus:outline-none sm:w-auto sm:flex-none"
                    aria-label="Export from date"
                  />
                </label>
                <label className="flex w-full items-center gap-2 text-xs font-bold text-text2 sm:w-auto">
                  To
                  <input
                    type="date"
                    value={toDate}
                    onChange={(e) => setToDate(e.target.value)}
                    className="min-w-0 flex-1 rounded-lg border border-borderDark bg-surfaceStrong px-2 py-1.5 text-sm text-textDefault transition-colors focus:border-primary focus:outline-none sm:w-auto sm:flex-none"
                    aria-label="Export to date"
                  />
                </label>
                <button
                  type="button"
                  disabled={downloading}
                  onClick={handleDownloadCsv}
                  aria-label="Download CSV"
                  title="Download CSV"
                  className="btn btn-outline btn-sm disabled:opacity-50"
                >
                  <Download size={15} />
                  <span className="hidden sm:inline">{downloading ? "Preparing CSV..." : "Download CSV"}</span>
                </button>
              </>
            )}
            <button
              type="button"
              onClick={expandAll}
              aria-label="Expand all"
              title="Expand all"
              className="btn btn-outline btn-sm"
            >
              <ChevronsUpDown size={15} />
              <span className="hidden sm:inline">Expand all</span>
            </button>
            <button
              type="button"
              onClick={collapseAll}
              aria-label="Collapse all"
              title="Collapse all"
              className="btn btn-outline btn-sm"
            >
              <ChevronsDownUp size={15} />
              <span className="hidden sm:inline">Collapse all</span>
            </button>
            {canReview && (
              <button
                type="button"
                onClick={openNextPending}
                aria-label="Next pending application"
                title="Next pending"
                className="btn btn-outline btn-sm"
              >
                <ArrowRight size={15} />
                <span>Next pending</span>
              </button>
            )}
            <label className="flex items-center gap-2 text-xs font-bold text-text2 sm:ml-auto">
              Sort
              <select
                value={sortMode}
                onChange={(e) => setSortMode(e.target.value as typeof sortMode)}
                aria-label="Sort applications"
                className="rounded-lg border border-borderDark bg-surfaceStrong px-2 py-1.5 text-sm font-normal text-textDefault focus:border-primary focus:outline-none"
              >
                <option value="pending-first">Still waiting first</option>
                <option value="newest">Newest first</option>
                <option value="oldest">Oldest first</option>
              </select>
            </label>
            <span className="text-xs font-mono text-text3">
              {visibleApplications.length} application{visibleApplications.length === 1 ? "" : "s"}
            </span>
          </div>
          </>
          )}
          </MobileFilterPanel>

          {visibleApplications.length > 0 && (
          <div className="space-y-4">
            {visibleApplications.map((app) => {
              const isPending = app.status === "submitted" || app.status === "under_review";
              const isReviewing = reviewingId === app.id;
              const isExpanded = expandedIds.has(app.id);
              const preferenceLabels = [app.role_preference_1, app.role_preference_2, app.role_preference_3]
                .filter((r): r is string => Boolean(r))
                .map((role, i) => `${["1st", "2nd", "3rd"][i]}: ${ROLE_LABELS_WITH_OWNER[role] ?? role.replace(/_/g, " ")}`);
              const preferences = preferenceLabels.join(" · ");
              const earlier = app.history ?? [];

              return (
                <article key={app.id} id={`application-${app.id}`} className="glass-panel rounded-xl overflow-hidden scroll-mt-24">
                  <button
                    type="button"
                    onClick={() => toggleExpanded(app.id)}
                    aria-expanded={isExpanded}
                    className="flex w-full items-center gap-3 px-4 py-4 text-left transition-colors hover:bg-bg3/60 sm:px-5"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
                        <span className="font-bold text-textDefault break-words">{app.applicant_name}</span>
                        <span
                          className={`inline-flex items-center px-2.5 py-1 rounded text-[10px] font-bold uppercase tracking-wider border ${STATUS_STYLES[app.status] ?? "bg-bg3 text-text2 border-soft"}`}
                        >
                          {app.status.replace(/_/g, " ")}
                        </span>
                      </span>
                      <span className="mt-1 flex flex-wrap gap-x-4 gap-y-0.5 text-xs text-text2">
                        <span className="min-w-0 break-all">{app.email}</span>
                        {app.matric_no && <span>{app.matric_no}</span>}
                        {app.department && <span>{app.department}</span>}
                        {app.level !== null && app.level !== undefined && (
                          <span>Level {app.level}</span>
                        )}
                        <span>Submitted {formatDate(app.created_at)}</span>
                      </span>
                      {preferenceLabels.length > 0 && (
                        <span className="mt-1 block text-xs text-text3">
                          Wants: {preferenceLabels[0]}
                          {preferenceLabels.length > 1 ? ` (+${preferenceLabels.length - 1} more)` : ""}
                        </span>
                      )}
                      {earlier.length > 0 && (
                        <span className="mt-1 block text-xs text-text3">
                          Previously applied {earlier.length === 1 ? "once" : `${earlier.length} times`} —{" "}
                          {[...earlier]
                            .reverse()
                            .map((prev) => `${prev.status.replace(/_/g, " ")} ${formatDate(prev.submittedAt)}`)
                            .join(" · ")}
                        </span>
                      )}
                      {priorMembers[app.email.toLowerCase()] ? (
                        <span className="mt-1 block text-xs text-text3">
                          Previously a member
                          {priorMembers[app.email.toLowerCase()] !== "active"
                            ? ` (${priorMembers[app.email.toLowerCase()]})`
                            : ""}
                        </span>
                      ) : null}
                    </span>
                    <ChevronDown
                      size={18}
                      className={`shrink-0 text-text3 transition-transform ${isExpanded ? "rotate-180" : ""}`}
                    />
                  </button>

                  {isExpanded && (
                    <div className="border-t border-soft px-4 py-5 sm:px-5 md:px-6">
                      <div className="mb-4 flex flex-wrap items-center gap-3">
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await navigator.clipboard.writeText(
                                `${window.location.origin}/dashboard/applications?application=${app.id}`,
                              );
                              toast.success("Link copied.");
                            } catch {
                              toast.error("Could not copy the link.");
                            }
                          }}
                          className="inline-flex items-center gap-1.5 text-sm font-semibold text-primary hover:underline"
                          aria-label="Copy link to this application"
                          title="Copy link"
                        >
                          <Link2 size={14} />
                          <span className="hidden sm:inline">Copy link to this application</span>
                        </button>
                      </div>
                      <div className="flex flex-col gap-4">
                        <div>
                          <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
                            {app.matric_no && (
                              <div className="flex gap-2"><dt className="w-24 shrink-0 font-semibold text-text3">Matric no.</dt><dd className="text-textDefault">{app.matric_no}</dd></div>
                            )}
                            <div className="flex gap-2"><dt className="w-24 shrink-0 font-semibold text-text3">Level</dt><dd className="text-textDefault">{app.level ? `${app.level}L` : "—"}</dd></div>
                            <div className="flex gap-2"><dt className="w-24 shrink-0 font-semibold text-text3">CGPA above 3.00</dt><dd className="text-textDefault">{app.cgpa_above_3 === null || app.cgpa_above_3 === undefined ? "—" : app.cgpa_above_3 ? "Yes" : "No"}</dd></div>
                            {app.gender && (
                              <div className="flex gap-2"><dt className="w-24 shrink-0 font-semibold text-text3">Gender</dt><dd className="text-textDefault">{app.gender}</dd></div>
                            )}
                            {app.department && (
                              <div className="flex gap-2"><dt className="w-24 shrink-0 font-semibold text-text3">Department</dt><dd className="text-textDefault">{app.department}</dd></div>
                            )}
                            {canReview && app.phone && (
                              <div className="flex gap-2"><dt className="w-24 shrink-0 font-semibold text-text3">Phone</dt><dd className="text-textDefault">{app.phone}</dd></div>
                            )}
                          </dl>
                          <p className="mt-3 text-sm text-text2">
                            <span className="font-bold text-textDefault">Email: </span>
                            <a href={`mailto:${app.email}`} className="break-all text-primary hover:underline">{app.email}</a>
                          </p>
                          <p className="mt-2 text-sm text-text2">
                            <span className="font-bold text-textDefault">Role preferences: </span>
                            {preferences || "—"}
                          </p>
                          {(app.working_groups?.length ||
                            app.skills?.length ||
                            app.time_commitment ||
                            app.leadership ||
                            app.referee_name ||
                            app.referee_email) && (
                            <div className="mt-2 space-y-1 text-sm text-text2">
                              {app.working_groups?.length ? (
                                <p>
                                  <span className="font-bold text-textDefault">Working groups: </span>
                                  {app.working_groups.join(" · ")}
                                </p>
                              ) : null}
                              {app.skills?.length ? (
                                <p>
                                  <span className="font-bold text-textDefault">Skills: </span>
                                  {app.skills.join(" · ")}
                                </p>
                              ) : null}
                              {app.time_commitment ? (
                                <p>
                                  <span className="font-bold text-textDefault">Time commitment: </span>
                                  {app.time_commitment}
                                </p>
                              ) : null}
                              {app.leadership ? (
                                <p>
                                  <span className="font-bold text-textDefault">Leadership experience: </span>
                                  {app.leadership}
                                </p>
                              ) : null}
                              {canReview && (app.referee_name || app.referee_email) ? (
                                <p>
                                  <span className="font-bold text-textDefault">Referee: </span>
                                  {app.referee_name ?? "—"}
                                  {app.referee_email ? (
                                    <>
                                      {" — "}
                                      <a href={`mailto:${app.referee_email}`} className="break-all text-primary hover:underline">{app.referee_email}</a>
                                    </>
                                  ) : null}
                                </p>
                              ) : null}
                            </div>
                          )}
                          {app.motivation_statement && (
                            <div className="mt-3">
                              <p className="text-sm font-bold text-textDefault">Motivation</p>
                              <p className="mt-1 whitespace-pre-wrap text-sm leading-relaxed text-text2 break-words">
                                {app.motivation_statement}
                              </p>
                            </div>
                          )}
                          {app.review_notes && (
                            <p className="mt-2 text-sm text-text2">
                              <span className="font-bold text-textDefault">Review notes: </span>
                              {app.review_notes}
                            </p>
                          )}
                          {app.messages && app.messages.length > 0 && (
                            <div className="mt-3">
                              <p className="text-sm font-bold text-textDefault">Messages from the applicant</p>
                              {app.messages.map((message) => (
                                <p key={message.id} className="mt-1 text-sm text-text2">
                                  {message.body}{" "}
                                  <span className="text-text3">· {formatDate(message.createdAt)}</span>
                                </p>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>

                      {canReview && isPending && !isReviewing && (
                        <div className="mt-4 flex gap-3 border-t border-soft pt-4">
                          <button
                            type="button"
                            onClick={() => openReview(app)}
                            aria-label="Review application"
                            title="Review application"
                            className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-bold text-white transition-colors hover:brightness-110"
                          >
                            <Eye size={16} />
                            <span>Review application</span>
                          </button>
                        </div>
                      )}

                      {canReview && isPending && isReviewing && (
                        <div className="mt-4 space-y-4 border-t border-soft pt-4">
                          {pendingReviewDraft && (
                            <DraftResumeBanner
                              savedAt={pendingReviewDraft.savedAt}
                              onResume={resumeSavedReviewDraft}
                              onDiscard={discardReviewDraft}
                            />
                          )}
                          <div>
                            <label className="block text-sm font-bold text-textDefault mb-2">
                              Assign role on accept
                            </label>
                            <select
                              value={selectedRole}
                              onChange={(e) => setSelectedRole(e.target.value)}
                              className="w-full rounded-lg border border-borderDark bg-surfaceStrong p-3 text-sm text-textDefault transition-colors focus:border-primary focus:outline-none md:w-80"
                            >
                              {assignableRoles.map((role) => (
                                <option key={role} value={role}>
                                  {ROLE_LABELS_WITH_OWNER[role] ?? role.replace(/_/g, " ")}
                                </option>
                              ))}
                            </select>
                            {selectedRole && ROLE_DESCRIPTIONS[selectedRole] && (
                              <p className="mt-1 text-xs text-text3">
                                {ROLE_DESCRIPTIONS[selectedRole]}
                              </p>
                            )}
                            {roleDefaultNote && (
                              <p className="mt-1 rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-xs text-warning">
                                {roleDefaultNote}
                              </p>
                            )}
                            {callerRole !== "owner" && (
                              <p className="mt-1 text-xs text-text3">
                                Owner and admin roles can only be assigned by the owner.
                              </p>
                            )}
                          </div>

                          <div>
                            <label className="block text-sm font-bold text-textDefault mb-2">
                              Review notes
                            </label>
                            <textarea
                              value={notes}
                              onChange={(e) => setNotes(e.target.value)}
                              rows={3}
                              placeholder="Notes for the record (optional). Notes on an accept or reject are sent with the decision email; notes on under-review stay on file."
                              className="w-full rounded-lg border border-borderDark bg-surfaceStrong p-3 text-sm text-textDefault transition-colors focus:border-primary focus:outline-none"
                            />
                          </div>

                          <div className="flex flex-wrap gap-3">
                            {app.status === "submitted" && (
                              <button
                                type="button"
                                disabled={submitting}
                                onClick={() => handleUnderReview(app)}
                                aria-label="Mark under review"
                                title="Mark under review"
                                className="flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-bold text-white transition-colors hover:opacity-90 disabled:opacity-50"
                              >
                                <Eye size={16} /> <span>Mark Under Review</span>
                              </button>
                            )}
                            <button
                              type="button"
                              disabled={submitting}
                              onClick={() => setConfirmDecision("accept")}
                              aria-label="Accept"
                              title="Accept"
                              className="flex items-center gap-2 rounded-lg bg-success px-4 py-2 text-sm font-bold text-white transition-colors hover:opacity-90 disabled:opacity-50"
                            >
                              <CheckCircle2 size={16} /> <span>Accept</span>
                            </button>
                            <button
                              type="button"
                              disabled={submitting}
                              onClick={() => setConfirmDecision("waitlist")}
                              aria-label="Waitlist"
                              title="Waitlist"
                              className="flex items-center gap-2 rounded-lg bg-accent px-4 py-2 text-sm font-bold text-white transition-colors hover:opacity-90 disabled:opacity-50"
                            >
                              <Clock size={16} /> <span>Waitlist</span>
                            </button>
                            <button
                              type="button"
                              disabled={submitting}
                              onClick={() => setConfirmDecision("reject")}
                              aria-label="Reject"
                              title="Reject"
                              className="flex items-center gap-2 rounded-lg bg-danger px-4 py-2 text-sm font-bold text-white transition-colors hover:opacity-90 disabled:opacity-50"
                            >
                              <XCircle size={16} /> <span>Reject</span>
                            </button>
                            <button
                              type="button"
                              disabled={submitting}
                              onClick={() => setReviewingId(null)}
                              aria-label="Cancel review"
                              title="Cancel"
                              className="flex items-center gap-2 rounded-lg border border-soft px-4 py-2 text-sm font-bold text-text2 transition-colors hover:text-textDefault"
                            >
                              <X size={16} /> <span className="hidden sm:inline">Cancel</span>
                            </button>
                          </div>
                        </div>
                      )}

                      {canReview && (
                        <div className="mt-4 flex gap-3 border-t border-soft pt-4">
                          <button
                            type="button"
                            disabled={deletingId === app.id}
                            onClick={() => setConfirmDelete(app)}
                            aria-label="Delete application"
                            title="Delete application"
                            className="inline-flex items-center gap-2 rounded-lg border border-danger/40 px-4 py-2 text-sm font-bold text-danger transition-colors hover:bg-danger/10 disabled:opacity-50"
                          >
                            <Trash2 size={16} /> <span className="hidden sm:inline">Delete application</span>
                          </button>
                        </div>
                      )}

                      <ConfirmDialog
                        open={confirmDecision !== null}
                        title={
                          confirmDecision === "accept"
                            ? `Accept ${app.applicant_name}?`
                            : confirmDecision === "waitlist"
                              ? `Waitlist ${app.applicant_name}?`
                              : `Reject ${app.applicant_name}?`
                        }
                        description={
                          confirmDecision === "accept"
                            ? `${app.applicant_name} will be accepted as ${ROLE_LABELS_WITH_OWNER[selectedRole] ?? selectedRole} and sent an invite link to set their password. They become an active member once they set it.`
                            : confirmDecision === "waitlist"
                              ? `${app.applicant_name} will be waitlisted${notes.trim() ? " with your note" : ""}. They can still be accepted or rejected later, and no email is sent now.`
                              : `${app.applicant_name} will be rejected${notes.trim() ? " with your note" : ""}. This cannot be undone from this page.`
                        }
                        confirmLabel={
                          confirmDecision === "accept"
                            ? "Yes, accept"
                            : confirmDecision === "waitlist"
                              ? "Yes, waitlist"
                              : "Yes, reject"
                        }
                        busy={submitting}
                        onConfirm={() => {
                          const decision = confirmDecision;
                          setConfirmDecision(null);
                          if (decision) void handleDecision(app, decision);
                        }}
                        onClose={() => setConfirmDecision(null)}
                      />
                    </div>
                  )}
                </article>
              );
            })}
          </div>
          )}
        </>
      )}
      <ConfirmDialog
        open={confirmDelete !== null}
        title={confirmDelete ? `Delete ${confirmDelete.applicant_name}'s application?` : "Delete this application?"}
        description={
          confirmDelete
            ? `This removes ${confirmDelete.applicant_name}'s card from the queue, but their history stays saved — if they apply again, you will still see this application (${confirmDelete.status.replace(/_/g, " ")} ${formatDate(confirmDelete.created_at)}).`
            : ""
        }
        confirmLabel="Yes, delete application"
        busy={confirmDelete !== null && deletingId === confirmDelete.id}
        onConfirm={() => {
          const app = confirmDelete;
          setConfirmDelete(null);
          if (app) void handleDelete(app);
        }}
        onClose={() => setConfirmDelete(null)}
      />
    </div>
  );
}
