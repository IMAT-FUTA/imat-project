"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ChevronDown } from "lucide-react";
import { createSupabaseClient } from "@/lib/supabase/client";
import { STATUS_LABEL } from "@/lib/defects";

type DraftItem = {
  key: string;
  kind: string;
  title: string;
  status: string;
  href: string;
  reviewNote: string | null;
  updatedAt: string;
};

const KIND_LABEL: Record<string, string> = {
  news: "Broadcast",
  wiki: "Wiki page",
  evidence: "Evidence",
  reports: "Report",
};

const KIND_HREF: Record<string, (id: string) => string> = {
  news: (id) => `/dashboard/news/${id}`,
  // Wiki rows are keyed by slug, not id.
  wiki: (slug) => `/dashboard/wiki/${slug}/edit`,
  // Evidence is edited inline on the manager page.
  evidence: () => "/dashboard/evidence",
  reports: (id) => `/dashboard/reports/${id}`,
};

function statusLabel(status: string): string {
  if (status === "pending_approval") return "Waiting for review";
  if (status === "draft") return "Draft";
  return status;
}

// Open/closed choice, keyed per member like the last-visit baseline
// (lib/lastVisit.ts) so a shared device never leaks one person's choice
// into another's. First visit is collapsed: no stored value means closed.
const STORAGE_PREFIX = "imat_continue_open";

function readStoredOpen(userId: string): boolean {
  try {
    return window.localStorage.getItem(`${STORAGE_PREFIX}_${userId}`) === "1";
  } catch {
    return false;
  }
}

function writeStoredOpen(userId: string, open: boolean): void {
  try {
    window.localStorage.setItem(`${STORAGE_PREFIX}_${userId}`, open ? "1" : "0");
  } catch {
    // Storage unavailable (private mode, blocked) — the card just stays collapsed.
  }
}

export default function ContinueStrip({ userId }: { userId: string | null }) {
  const [fullName, setFullName] = useState<string | null>(null);
  const [role, setRole] = useState<string | null>(null);
  const [myDefects, setMyDefects] = useState<
    { id: string; title: string; status: string; updated_at: string }[]
  >([]);
  const [myDefectsCount, setMyDefectsCount] = useState(0);
  const [drafts, setDrafts] = useState<DraftItem[]>([]);
  const [draftsCount, setDraftsCount] = useState(0);
  const [returned, setReturned] = useState<DraftItem[]>([]);
  const [returnedCount, setReturnedCount] = useState(0);
  const [loaded, setLoaded] = useState(false);
  // Collapsed by default; the stored choice is restored on mount.
  const [open, setOpen] = useState(false);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!userId) return;
    setOpen(readStoredOpen(userId));
  }, [userId]);

  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    const fetchAll = async () => {
      const supabase = createSupabaseClient();
      const [profile, defects, news, wiki, evidence, reports] = await Promise.all([
        supabase.from("users").select("full_name, role").eq("id", userId).single(),
        supabase
          .from("defects")
          .select("id, title, status, updated_at", { count: "exact" })
          .or(`reported_by.eq.${userId},assigned_to.eq.${userId}`)
          .neq("status", "resolved")
          .order("updated_at", { ascending: false })
          .limit(3),
        supabase
          .from("announcements")
          .select("id, title, status, review_note, updated_at")
          .in("status", ["draft", "pending_approval"])
          .or(`author_id.eq.${userId},submitted_by.eq.${userId}`)
          .order("updated_at", { ascending: false }),
        supabase
          .from("wiki_pages")
          .select("slug, title, status, review_note, updated_at")
          .in("status", ["draft", "pending_approval"])
          .eq("author_id", userId)
          .order("updated_at", { ascending: false }),
        supabase
          .from("evidence_gallery")
          .select("id, title, status, review_note, updated_at")
          .in("status", ["draft", "pending_approval"])
          .eq("created_by", userId)
          .order("updated_at", { ascending: false }),
        supabase
          .from("reports")
          .select("id, title, status, review_note, updated_at")
          .in("status", ["draft", "pending_approval"])
          .eq("authored_by", userId)
          .order("updated_at", { ascending: false }),
      ]);
      if (cancelled) return;
      if (profile.data?.full_name) setFullName(profile.data.full_name);
      if (profile.data?.role) setRole(profile.data.role);
      setMyDefects(defects.data ?? []);
      setMyDefectsCount(defects.count ?? 0);
      // Drafts and "returned for changes" are the same rows split by
      // whether an approver left a note: a draft with a review note was
      // sent back, a draft without one is still being worked on.
      const all: DraftItem[] = [];
      const rows: { kind: string; data: { id?: string; slug?: string; title: string; status: string; review_note: string | null; updated_at: string }[] }[] = [
        { kind: "news", data: news.data ?? [] },
        { kind: "wiki", data: wiki.data ?? [] },
        { kind: "evidence", data: evidence.data ?? [] },
        { kind: "reports", data: reports.data ?? [] },
      ];
      for (const { kind, data } of rows) {
        for (const row of data) {
          const key = row.slug ?? row.id ?? `${kind}-${row.title}`;
          all.push({
            key: `${kind}-${key}`,
            kind,
            title: row.title,
            status: row.status,
            href: KIND_HREF[kind](key),
            reviewNote: row.review_note,
            updatedAt: row.updated_at,
          });
        }
      }
      all.sort((a, b) => +new Date(b.updatedAt) - +new Date(a.updatedAt));
      const draftsOnly = all.filter((item) => !item.reviewNote);
      const returnedOnly = all.filter((item) => item.reviewNote);
      setDrafts(draftsOnly.slice(0, 5));
      setReturned(returnedOnly.slice(0, 3));
      // Exact counts: the four content queries are uncapped (a member's
      // own drafts are few), so the split lists are the true totals.
      setDraftsCount(draftsOnly.length);
      setReturnedCount(returnedOnly.length);
      setLoaded(true);
    };
    void fetchAll();
    return () => {
      cancelled = true;
    };
  }, [userId]);

  const closePanel = () => {
    setOpen(false);
    if (userId) writeStoredOpen(userId, false);
  };

  // Close on outside click or Escape while the panel is open. Focus
  // returns to the toggle on Escape so keyboard users don't lose place.
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as Node | null;
      if (panelRef.current?.contains(target) || toggleRef.current?.contains(target)) return;
      closePanel();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        closePanel();
        toggleRef.current?.focus();
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
    // closePanel is stable by construction (only setOpen + storage write).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, userId]);

  if (!userId || !loaded) return null;

  const hasAnything = myDefectsCount > 0 || draftsCount > 0 || returnedCount > 0;
  const isApprover = role === "owner" || role === "admin";
  const pendingTotal = myDefectsCount + draftsCount + returnedCount;
  const greeting = fullName ? `Welcome back, ${fullName}` : "Welcome back";
  const summaryParts: string[] = [];
  if (myDefectsCount > 0)
    summaryParts.push(`${myDefectsCount} open defect${myDefectsCount === 1 ? "" : "s"}`);
  if (draftsCount > 0) summaryParts.push(`${draftsCount} draft${draftsCount === 1 ? "" : "s"}`);
  if (returnedCount > 0) summaryParts.push(`${returnedCount} returned`);
  const summary = summaryParts.join(" · ");

  const toggleOpen = () => {
    const next = !open;
    setOpen(next);
    if (userId) writeStoredOpen(userId, next);
  };

  return (
    <section aria-label="Continue where you left off" className="card relative p-5 sm:p-6">
      {!hasAnything ? (
        <>
          <h2 className="text-lg font-black text-textDefault">
            {greeting} — continue where you left off
          </h2>
          <p className="mt-2 text-sm text-text2">
            Nothing waiting for you — you&apos;re all caught up. New defects, drafts and returned items will
            show up here.
          </p>
        </>
      ) : (
        <>
          <button
            type="button"
            ref={toggleRef}
            onClick={toggleOpen}
            aria-expanded={open}
            aria-controls="continue-panel"
            className="flex w-full items-center justify-between gap-3 text-left"
          >
            <span className="min-w-0">
              <span className="block text-lg font-black text-textDefault">
                {greeting} — continue where you left off
              </span>
              <span className="mt-1 block text-sm font-semibold text-text2">{summary}</span>
            </span>
            <ChevronDown
              aria-hidden="true"
              size={20}
              className={`shrink-0 text-text3 transition-transform ${open ? "rotate-180" : ""}`}
            />
          </button>
          {open && (
            <div
              id="continue-panel"
              role="region"
              aria-label="Your unfinished work"
              ref={panelRef}
              className="card absolute inset-x-0 top-full z-20 mt-2 max-h-[70vh] overflow-y-auto p-5 sm:p-6"
            >
              {!isApprover && pendingTotal > 0 && (
                <p className="text-sm font-semibold text-textDefault">
                  You have {pendingTotal} item{pendingTotal === 1 ? "" : "s"} waiting —{" "}
                  {draftsCount} draft{draftsCount === 1 ? "" : "s"} or pending, {returnedCount} returned,{" "}
                  {myDefectsCount} open defect{myDefectsCount === 1 ? "" : "s"}.
                </p>
              )}
              <div className="mt-4 grid grid-cols-1 gap-5 md:grid-cols-3">
                <div>
                  <h3 className="text-xs font-black uppercase tracking-wider text-text3">
                    My defects {myDefectsCount > 0 ? `(${myDefectsCount} open)` : ""}
                  </h3>
                  {myDefects.length === 0 ? (
                    <p className="mt-2 text-sm text-text3">No open defects reported by or assigned to you.</p>
                  ) : (
                    <ul className="mt-2 space-y-2">
                      {myDefects.map((defect) => (
                        <li key={defect.id}>
                          <Link href={`/dashboard/defects/${defect.id}`} className="group block">
                            <span className="block text-sm font-semibold text-textDefault group-hover:text-primary group-hover:underline">
                              {defect.title}
                            </span>
                            <span className="text-xs text-text3">
                              {defect.id} · {STATUS_LABEL[defect.status] ?? defect.status}
                            </span>
                          </Link>
                        </li>
                      ))}
                    </ul>
                  )}
                  {myDefectsCount > 0 && (
                    <Link href="/dashboard/defects?mine=1" className="mt-2 inline-block text-sm font-semibold text-primary hover:underline">
                      All my open defects →
                    </Link>
                  )}
                </div>

                <div>
                  <h3 className="text-xs font-black uppercase tracking-wider text-text3">
                    My drafts {draftsCount > 0 ? `(${draftsCount})` : ""}
                  </h3>
                  {drafts.length === 0 ? (
                    <p className="mt-2 text-sm text-text3">No draft or pending news, wiki pages, evidence or reports.</p>
                  ) : (
                    <ul className="mt-2 space-y-2">
                      {drafts.map((item) => (
                        <li key={item.key}>
                          <Link href={item.href} className="group block">
                            <span className="block text-sm font-semibold text-textDefault group-hover:text-primary group-hover:underline">
                              {item.title}
                            </span>
                            <span className="text-xs text-text3">
                              {KIND_LABEL[item.kind] ?? item.kind} · {statusLabel(item.status)}
                            </span>
                          </Link>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                <div>
                  <h3 className="text-xs font-black uppercase tracking-wider text-text3">
                    Returned for changes {returnedCount > 0 ? `(${returnedCount})` : ""}
                  </h3>
                  {returned.length === 0 ? (
                    <p className="mt-2 text-sm text-text3">Nothing sent back — your submissions are in good shape.</p>
                  ) : (
                    <ul className="mt-2 space-y-3">
                      {returned.map((item) => (
                        <li key={item.key}>
                          <Link href={item.href} className="group block">
                            <span className="block text-sm font-semibold text-textDefault group-hover:text-primary group-hover:underline">
                              {item.title}
                            </span>
                            <span className="mt-0.5 block text-xs italic leading-relaxed text-warning line-clamp-2">
                              “{item.reviewNote}”
                            </span>
                            <span className="text-xs font-semibold text-primary">Fix it →</span>
                          </Link>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            </div>
          )}
        </>
      )}
    </section>
  );
}
