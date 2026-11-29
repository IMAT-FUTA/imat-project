"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createSupabaseClient } from "@/lib/supabase/client";
import { FileText, Download, Loader2 } from "lucide-react";
import { PDFViewer, PDFDownloadLink } from "@react-pdf/renderer";
import { ReportDocument } from "@/components/pdf/ReportDocument";
import { toast } from "react-hot-toast";
import { useRouter } from "next/navigation";
import { logActivityEvent } from "@/lib/activity/logEvent";
import { Breadcrumbs } from "@/components/layout/Breadcrumbs";
import ConfirmDialog from "@/components/ui/ConfirmDialog";
import { boardCategory } from "@/lib/defects";
import { severityBadgeText } from "@/lib/severity";
import DraftResumeBanner from "@/components/ui/DraftResumeBanner";
import { useFormDraft } from "@/lib/drafts";

// The inline PDF preview needs a wide viewport. Touch alone does not make a
// device "mobile" — a touch laptop still shows the preview fine.
function isNarrowViewport() {
  if (typeof window === "undefined") return false;
  return window.innerWidth < 1024;
}

type DbDefect = {
  id: string;
  title: string;
  description: string;
  category: string;
  severity: number;
  status: string;
  photos: string[];
  created_at: string;
  campus_zones: { name: string }[] | { name: string } | null;
};

type Defect = {
  id: string;
  title: string;
  description: string;
  category: string;
  severity: number;
  status: string;
  photos: string[];
  created_at: string;
  campus_zones: { name: string } | null;
};

function normalizeDefect(d: DbDefect): Defect {
  return {
    ...d,
    campus_zones: Array.isArray(d.campus_zones)
      ? (d.campus_zones[0] ?? null)
      : d.campus_zones,
  };
}

function formatPeriodDate(iso: string) {
  if (!iso) return "";
  return new Date(`${iso}T00:00:00`).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

// Autosave draft (retention audit TOP 5 #2): title, period and the
// excluded-defect choices are saved to localStorage as typed and offered
// back with a Resume banner — never applied silently, cleared only on a
// successful save/submit. The default period (last 3 months) does not count
// as draft content, so an untouched form never shows a banner.
type ReportDraftData = {
  title: string;
  periodStart: string;
  periodEnd: string;
  excludedIds: string[];
};

const REPORT_DRAFT_KEY = "imat_draft_report_new";

function defaultPeriod(): { start: string; end: string } {
  const end = new Date();
  const start = new Date();
  start.setMonth(start.getMonth() - 3);
  return { start: start.toISOString().split("T")[0], end: end.toISOString().split("T")[0] };
}

export default function ReportGenerator() {
  const router = useRouter();
  const [defects, setDefects] = useState<Defect[]>([]);
  const [excludedIds, setExcludedIds] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [isNarrow, setIsNarrow] = useState(false);

  // The title is derived from the chosen period, never a stale hardcoded
  // quarter. The author can override it; clearing the field falls back to
  // the derived title.
  const [title, setTitle] = useState("");
  const [periodStart, setPeriodStart] = useState("");
  const [periodEnd, setPeriodEnd] = useState("");
  const [authorName, setAuthorName] = useState("");
  const [userId, setUserId] = useState<string | null>(null);

  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [confirmPublish, setConfirmPublish] = useState(false);

  // The default period is computed once, so the draft check can tell a
  // deliberately chosen period apart from the untouched default.
  const [periodDefault] = useState(defaultPeriod);
  // Exclusions a resumed draft asked for, applied once the defects for the
  // restored period have loaded (fetchDefects keeps only exclusions that
  // still exist in the period).
  const pendingExclusionsRef = useRef<string[] | null>(null);

  const draftValue = useMemo<ReportDraftData>(
    () => ({ title, periodStart, periodEnd, excludedIds: [...excludedIds] }),
    [title, periodStart, periodEnd, excludedIds],
  );
  const { pendingDraft, resumeDraft, discardDraft, clearDraft } = useFormDraft(
    REPORT_DRAFT_KEY,
    draftValue,
    (d) =>
      d.title.trim().length > 0 ||
      d.excludedIds.length > 0 ||
      d.periodStart !== periodDefault.start ||
      d.periodEnd !== periodDefault.end,
  );

  const resumeSavedDraft = () => {
    const data = resumeDraft();
    if (!data) return;
    pendingExclusionsRef.current = data.excludedIds;
    setTitle(data.title);
    setPeriodStart(data.periodStart);
    setPeriodEnd(data.periodEnd);
    toast.success("Draft restored.");
  };

  const derivedTitle = useMemo(() => {
    if (!periodStart || !periodEnd) return "Infrastructure Assessment Report";
    return `Infrastructure Assessment Report — ${formatPeriodDate(periodStart)} to ${formatPeriodDate(periodEnd)}`;
  }, [periodStart, periodEnd]);
  const effectiveTitle = title.trim() || derivedTitle;

  const includedDefects = useMemo(
    () => defects.filter((d) => !excludedIds.has(d.id)),
    [defects, excludedIds],
  );

  const fetchDefects = useCallback(async (start: string, end: string) => {
    const supabase = createSupabaseClient();
    setFetchError(null);
    // The period is a real filter now: only defects reported inside it are
    // included. The end date is inclusive (up to the end of that day).
    const endExclusive = new Date(`${end}T00:00:00`);
    endExclusive.setDate(endExclusive.getDate() + 1);
    const { data, error } = await supabase
      .from("defects")
      .select(
        `
          id, title, description, category, severity, status, photos, created_at,
          campus_zones(name)
        `,
      )
      .in("status", ["assessed", "resolved", "escalated"])
      .gte("created_at", `${start}T00:00:00`)
      .lt("created_at", endExclusive.toISOString())
      .order("severity", { ascending: false });

    if (error || !data) {
      setFetchError("Could not load defects for this period. Check your connection and try again.");
      setDefects([]);
      // Keep the exclusions: the next successful fetch re-applies the
      // ones that still exist in the period.
    } else {
      const normalized = (data as DbDefect[]).map(normalizeDefect);
      setDefects(normalized);
      // A period change no longer wipes the member's exclusions: choices
      // for defects that are still in the new period carry over, and a
      // resumed draft's exclusions merge in with them.
      const dataIds = new Set(normalized.map((d) => d.id));
      setExcludedIds((prev) => {
        const kept = new Set([...prev].filter((id) => dataIds.has(id)));
        if (pendingExclusionsRef.current) {
          const wanted = new Set(pendingExclusionsRef.current);
          pendingExclusionsRef.current = null;
          for (const id of wanted) {
            if (dataIds.has(id)) kept.add(id);
          }
        }
        return kept;
      });
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    const updateViewport = () => setIsNarrow(isNarrowViewport());
    updateViewport();
    window.addEventListener("resize", updateViewport);

    const initData = async () => {
      const supabase = createSupabaseClient();

      const { data: { session } } = await supabase.auth.getSession();
      if (session) {
        setUserId(session.user.id);
        const { data: profile } = await supabase
          .from("users")
          .select("full_name, email")
          .eq("id", session.user.id)
          .single();
        // Never let a placeholder name land in the PDF.
        setAuthorName(
          profile?.full_name ||
            session.user.user_metadata?.full_name ||
            session.user.email?.split("@")[0] ||
            "IMAT",
        );
      }

      // Default period: the last 3 months. Keep a period a restored draft
      // already picked — only fill in when nothing is set yet.
      setPeriodEnd((prev) => prev || periodDefault.end);
      setPeriodStart((prev) => prev || periodDefault.start);
    };

    void initData();

    return () => window.removeEventListener("resize", updateViewport);
    // periodDefault never changes (useState initial value).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Re-fetch whenever the period changes, so the report only ever contains
  // defects from inside the chosen dates.
  useEffect(() => {
    if (!periodStart || !periodEnd) return;
    setLoading(true);
    void fetchDefects(periodStart, periodEnd);
  }, [periodStart, periodEnd, fetchDefects]);

  const validate = (): string | null => {
    if (!periodStart || !periodEnd) return "Choose a start and end date for the report period.";
    if (periodEnd < periodStart) return "The period end date must be on or after the start date.";
    if (!effectiveTitle) return "Give the report a title.";
    return null;
  };

  const saveReportToDatabase = async (status: "draft" | "pending_approval") => {
    const problem = validate();
    if (problem) {
      setFormError(problem);
      toast.error(problem);
      return;
    }
    if (!userId) {
      toast.error("You must be authenticated to save a report.");
      return;
    }
    setFormError(null);
    setSaving(true);
    const supabase = createSupabaseClient();

    const { data: insertedReport, error } = await supabase.from("reports").insert({
      title: effectiveTitle,
      period_start: periodStart,
      period_end: periodEnd,
      authored_by: userId,
      status,
      defects_included: includedDefects.map((d) => d.id),
      // Freeze the included defects as they were at publish time, so the
      // archived report never changes when a defect is later edited or
      // deleted. The viewer reads this snapshot first and only falls back
      // to live rows for reports saved before this change.
      summary_stats: { defects: includedDefects },
    }).select("id").single();

    if (error) {
      toast.error("Failed to save report to database.");
      console.error("Report generation failed.");
    } else {
      if (status === "pending_approval") {
        // Tell the approvers (server-side delivery — client inserts are RLS-blocked).
        try {
          await fetch("/api/approvals/notify", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ kind: "report", id: insertedReport?.id, mode: "submitted" }),
          });
        } catch (notifyError) {
          console.warn("Approval notification failed.", notifyError);
        }
      }

      await logActivityEvent(supabase, {
        eventType: status === "pending_approval" ? "report_submitted" : "report_created",
        entityType: "report",
        entityId: insertedReport?.id ?? null,
        title: `${status === "pending_approval" ? "Submitted report for approval" : "Saved draft"} report: ${effectiveTitle}`,
        actorId: userId,
        details: {
          periodStart,
          periodEnd,
          includedDefects: includedDefects.length,
        },
        isRelevant: true,
      });

      toast.success(
        status === "pending_approval"
          ? "Submitted for approval. An owner or admin will review it before it publishes."
          : "Report saved as a draft.",
      );
      clearDraft();
      // Land on the filtered list so the just-saved report is visible:
      // Drafts for a draft, Pending approval for a submission.
      router.push(status === "pending_approval" ? "/dashboard/reports?status=pending" : "/dashboard/reports?status=draft");
    }
    setSaving(false);
  };

  if (loading) {
    return <div className="p-12 flex justify-center"><Loader2 className="animate-spin text-primary" size={32}/></div>;
  }

  return (
    <div className="max-w-7xl mx-auto animate-in fade-in duration-500 pb-20">
      <Breadcrumbs className="mb-8" />

      <div className="mb-8">
        <h1 className="text-3xl font-bold text-textDefault flex items-center gap-3">
          <FileText className="text-primary"/> Report Engine Studio
        </h1>
        <p className="text-text2 mt-2">
          Compile and generate official formatted PDF reports for the FUTA Works Department.
        </p>
      </div>

      {pendingDraft && (
        <div className="mb-8">
          <DraftResumeBanner
            savedAt={pendingDraft.savedAt}
            onResume={resumeSavedDraft}
            onDiscard={discardDraft}
          />
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-4 gap-8">

         {/* Configuration Sidebar */}
         <div className="lg:col-span-1 space-y-6">
            <div className="bg-bg2 border border-soft rounded-xl p-6">
               <h2 className="text-sm font-bold text-textDefault uppercase font-mono mb-4 border-b border-soft pb-2">Document Settings</h2>

               <div className="space-y-4">
                  <div>
                    <label htmlFor="report-title" className="block text-xs font-bold text-text3 uppercase mb-1">Report Title</label>
                    <input
                      id="report-title"
                      type="text"
                      value={title}
                      maxLength={160}
                      placeholder={derivedTitle}
                      onChange={e => setTitle(e.target.value)}
                      className="w-full bg-bg border border-soft rounded p-2 text-sm text-textDefault focus:outline-none focus:border-primary"
                    />
                    <p className="mt-1 text-xs text-text3">Leave blank to use the period-based title above.</p>
                  </div>
                  <div>
                    <label htmlFor="period-start" className="block text-xs font-bold text-text3 uppercase mb-1">Period Start *</label>
                    <input
                      id="period-start"
                      type="date"
                      value={periodStart}
                      onChange={e => setPeriodStart(e.target.value)}
                      className="w-full bg-bg border border-soft rounded p-2 text-sm text-textDefault focus:outline-none focus:border-primary"
                    />
                  </div>
                  <div>
                    <label htmlFor="period-end" className="block text-xs font-bold text-text3 uppercase mb-1">Period End *</label>
                    <input
                      id="period-end"
                      type="date"
                      value={periodEnd}
                      onChange={e => setPeriodEnd(e.target.value)}
                      className="w-full bg-bg border border-soft rounded p-2 text-sm text-textDefault focus:outline-none focus:border-primary"
                    />
                  </div>
               </div>

               {formError && (
                 <p role="alert" className="mt-4 rounded-lg border border-danger/40 bg-danger/10 px-3 py-2 text-sm text-danger">
                   {formError}
                 </p>
               )}

               <div className="mt-8 pt-6 border-t border-soft">
                  <div className="text-xs font-mono text-text3 mb-4">
                    Included Data: <strong className="text-textDefault">{includedDefects.length} of {defects.length} defects</strong>
                  </div>

                  <div className="space-y-3">
                    <PDFDownloadLink
                      document={<ReportDocument title={effectiveTitle} periodStart={periodStart} periodEnd={periodEnd} authorName={authorName} defects={includedDefects} />}
                      fileName={`IMAT_Report_${periodEnd}.pdf`}
                      className="hidden w-full text-center px-4 py-3 bg-primary/10 text-primary hover:bg-primary/20 font-bold text-sm rounded-lg border border-primary/30 transition-colors lg:flex justify-center items-center gap-2"
                    >
                      {({ loading }) => (loading ? <span>Rendering Component...</span> : <><Download size={16}/> Download PDF File</>)}
                    </PDFDownloadLink>

                    <button
                      onClick={() => void saveReportToDatabase("draft")}
                      disabled={saving}
                      className="w-full px-4 py-3 bg-bg border border-soft text-textDefault hover:border-primary font-bold text-sm rounded-lg transition-colors flex justify-center items-center gap-2 disabled:opacity-50"
                    >
                      {saving ? <Loader2 size={16} className="animate-spin" /> : <FileText size={16} />}
                      Save as Draft
                    </button>

                    <button
                      onClick={() => setConfirmPublish(true)}
                      disabled={saving}
                      className="w-full px-4 py-3 bg-primary hover:brightness-110 text-white font-bold text-sm rounded-lg transition-colors flex justify-center items-center gap-2 disabled:opacity-50"
                    >
                      {saving ? <Loader2 size={16} className="animate-spin" /> : <FileText size={16} />}
                      Submit for approval
                    </button>
                  </div>
               </div>
            </div>

            {/* Defects in this period — uncheck any that should not be in the report. */}
            <div className="bg-bg2 border border-soft rounded-xl p-6">
              <h2 className="text-sm font-bold text-textDefault uppercase font-mono mb-1 border-b border-soft pb-2">
                Defects in this period ({includedDefects.length})
              </h2>
              <p className="mb-4 text-xs text-text3">Only assessed, resolved or escalated defects reported inside the period. Uncheck any to leave it out.</p>
              {fetchError ? (
                <div>
                  <p role="alert" className="rounded-lg border border-danger/40 bg-danger/10 px-3 py-2 text-sm text-danger">{fetchError}</p>
                  <button
                    type="button"
                    onClick={() => {
                      setLoading(true);
                      void fetchDefects(periodStart, periodEnd);
                    }}
                    className="mt-3 rounded-lg border border-primary bg-primary/10 px-3 py-2 text-sm font-semibold text-primary hover:bg-primary/15"
                  >
                    Try again
                  </button>
                </div>
              ) : defects.length === 0 ? (
                <p className="text-sm text-text3">No assessed, resolved or escalated defects were reported in this period.</p>
              ) : (
                <ul className="max-h-96 space-y-2 overflow-y-auto pr-1">
                  {defects.map((defect) => (
                    <li key={defect.id}>
                      <label className="flex cursor-pointer items-start gap-2 rounded-lg border border-soft bg-bg px-3 py-2 text-sm hover:border-primary/50">
                        <input
                          type="checkbox"
                          checked={!excludedIds.has(defect.id)}
                          onChange={(e) => {
                            const checked = e.target.checked;
                            setExcludedIds((current) => {
                              const next = new Set(current);
                              if (checked) next.delete(defect.id);
                              else next.add(defect.id);
                              return next;
                            });
                          }}
                          className="mt-0.5 shrink-0 accent-primary"
                        />
                        <span className="min-w-0">
                          <span className="block truncate font-semibold text-textDefault" title={defect.title}>{defect.title}</span>
                          <span className="mt-0.5 block text-xs text-text3">
                            {defect.id} · {boardCategory(defect.category) ?? defect.category} · {severityBadgeText(defect.severity)}
                          </span>
                        </span>
                      </label>
                    </li>
                  ))}
                </ul>
              )}
            </div>
         </div>

         {/* PDF Live Preview Window */}
         <div className="lg:col-span-3 bg-bg2 border border-soft rounded-xl overflow-hidden min-h-[420px] md:h-[800px] flex flex-col">
            <div className="p-3 bg-bg border-b border-soft flex items-center justify-between">
              <div className="text-xs font-mono text-text3 flex items-center gap-2">
                 <div className="w-2 h-2 rounded-full bg-success animate-pulse"></div> Live Preview Engine
              </div>
            </div>

            {isNarrow ? (
              <div className="flex-grow bg-bg flex items-center justify-center p-6 text-center">
                <div className="max-w-md space-y-4">
                  <div className="text-sm font-bold text-textDefault">Live preview is not available on narrow screens.</div>
                  <p className="text-sm text-text2">Use the download button to open the generated PDF, or switch to a wider screen for inline preview.</p>
                  <PDFDownloadLink
                    document={<ReportDocument title={effectiveTitle} periodStart={periodStart} periodEnd={periodEnd} authorName={authorName} defects={includedDefects} />}
                    fileName={`IMAT_Report_${periodEnd}.pdf`}
                    className="inline-flex w-full justify-center px-4 py-3 bg-primary hover:brightness-110 text-white font-bold text-sm rounded-lg transition-colors"
                  >
                    {({ loading }) => (loading ? <span>Preparing PDF...</span> : <span>Download PDF File</span>)}
                  </PDFDownloadLink>
                </div>
              </div>
            ) : (
              <div className="flex-grow bg-[#525659]">
                <PDFViewer width="100%" height="100%" className="border-none">
                  <ReportDocument
                     title={effectiveTitle}
                     periodStart={periodStart}
                     periodEnd={periodEnd}
                     authorName={authorName}
                     defects={includedDefects}
                  />
                </PDFViewer>
              </div>
            )}
         </div>

      </div>

      <ConfirmDialog
        open={confirmPublish}
        title="Submit this report for approval?"
        description={`"${effectiveTitle}" (${formatPeriodDate(periodStart)} to ${formatPeriodDate(periodEnd)}) will be sent to the approvals queue with ${includedDefects.length} defect${includedDefects.length === 1 ? "" : "s"} included. An owner or admin reviews it before it appears on the masterlist for members.`}
        confirmLabel="Yes, submit for approval"
        busy={saving}
        onConfirm={() => {
          setConfirmPublish(false);
          void saveReportToDatabase("pending_approval");
        }}
        onClose={() => setConfirmPublish(false)}
      />
    </div>
  );
}
