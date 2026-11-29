"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, X } from "lucide-react";
import { createSupabaseClient } from "@/lib/supabase/client";
import { clearTrackedReport, readTrackedReport } from "@/lib/trackedReport";
import { publicStatusMeta } from "@/lib/defects";

/**
 * "Your report DEF-X is now Under Assessment" (retention audit TOP 5 #4).
 *
 * Reads the tracking ID remembered from the visitor's own /report
 * submission and shows a strip above the evidence board while the report
 * is still open. It disappears — and clears the stored ID — once the
 * report is resolved, the defect is gone, or the visitor dismisses it.
 * Renders nothing when no report is remembered.
 */
export default function YourReportStrip() {
  const [report, setReport] = useState<{ id: string; title: string; status: string } | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const tracked = readTrackedReport();
    if (!tracked) {
      setReady(true);
      return;
    }
    let cancelled = false;
    const load = async () => {
      const supabase = createSupabaseClient();
      const { data } = await supabase
        .from("defects")
        .select("id, title, status")
        .eq("id", tracked.id)
        .maybeSingle();
      if (cancelled) return;
      if (!data || data.status === "resolved") {
        // Resolved or gone — the strip's job is done; forget the report.
        clearTrackedReport();
        setReport(null);
      } else {
        setReport({ id: data.id, title: data.title, status: data.status });
      }
      setReady(true);
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, []);

  if (!ready || !report) return null;

  const statusLabel = publicStatusMeta(report.status).label;

  return (
    <div className="border-b border-soft bg-bg2">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 sm:px-6">
        <span className="inline-flex items-center gap-2 rounded-full border border-primary/40 bg-primary/10 px-3 py-1 font-mono text-[11px] font-bold uppercase tracking-wider text-primary">
          Your report
        </span>
        <p className="min-w-0 flex-1 text-sm text-textDefault">
          Your report{" "}
          <span className="font-mono font-bold">{report.id}</span> is now{" "}
          <strong>{statusLabel}</strong>
          <span className="text-text2"> — {report.title}</span>
        </p>
        <Link
          href={`/issues/${report.id}`}
          className="inline-flex shrink-0 items-center gap-1 text-sm font-bold text-primary hover:underline"
        >
          View it <ArrowRight size={14} />
        </Link>
        <button
          type="button"
          onClick={() => {
            clearTrackedReport();
            setReport(null);
          }}
          className="shrink-0 rounded-md p-1 text-text3 transition-colors hover:text-textDefault"
          aria-label="Dismiss your report reminder"
        >
          <X size={16} />
        </button>
      </div>
    </div>
  );
}
