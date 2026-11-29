"use client";

import { useEffect, useState } from "react";
import { createSupabaseClient } from "@/lib/supabase/client";
import { FileText, Download, Loader2 } from "lucide-react";
import { PDFViewer, PDFDownloadLink } from "@react-pdf/renderer";
import { ReportDocument } from "@/components/pdf/ReportDocument";
import Link from "next/link";
import { format } from "date-fns";
import BackLink from "@/components/layout/BackLink";

// The inline PDF preview needs a wide viewport — touch alone does not make
// a device "mobile" (a touch laptop still previews fine).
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

type ReportConfig = {
  title: string;
  period_start: string;
  period_end: string;
  status: string;
  created_at: string;
  authored_by: { full_name: string } | null;
  summary_stats: { defects?: Defect[] } | null;
};

export default function ExistingReportViewer({ reportId }: { reportId: string }) {
  const [defects, setDefects] = useState<Defect[]>([]);
  const [reportConfig, setReportConfig] = useState<ReportConfig | null>(null);
  const [loading, setLoading] = useState(true);
  const [isNarrow, setIsNarrow] = useState(false);

  useEffect(() => {
    const updateViewport = () => {
      setIsNarrow(isNarrowViewport());
    };

    updateViewport();
    window.addEventListener("resize", updateViewport);

    const fetchReportData = async () => {
      const supabase = createSupabaseClient();
      
      const { data: report, error } = await supabase
        .from("reports")
        .select(`
          *,
          authored_by:users!reports_authored_by_fkey(full_name)
        `)
        .eq("id", reportId)
        .single();

      if (report && !error) {
         setReportConfig(report);

         // Prefer the snapshot frozen at publish time, so the archive never
         // changes when a defect is later edited or deleted. Reports saved
         // before snapshots existed fall back to live rows.
         const snapshot = (report.summary_stats as { defects?: Defect[] } | null)?.defects;
         if (snapshot && snapshot.length > 0) {
            setDefects(snapshot);
         } else if (report.defects_included && report.defects_included.length > 0) {
            const { data: dData } = await supabase
              .from("defects")
              .select(`
                id, title, description, category, severity, status, photos,
                campus_zones(name)
              `)
              .in("id", report.defects_included)
              .order("severity", { ascending: false });

            setDefects((dData as DbDefect[] || []).map(normalizeDefect));
         }
      }
      setLoading(false);
    };

    fetchReportData();
    return () => window.removeEventListener("resize", updateViewport);
  }, [reportId]);

  if (loading) {
     return <div className="p-12 flex justify-center"><Loader2 className="animate-spin text-primary" size={32}/></div>;
  }

  if (!reportConfig) {
     return (
       <div className="mx-auto max-w-2xl p-12 text-center">
         <h1 className="text-xl font-bold text-textDefault">Report not found</h1>
         <p className="mt-2 text-sm text-text2">This report may have been deleted, or the link is wrong.</p>
         <Link href="/dashboard/reports" className="mt-4 inline-block rounded-lg border border-primary bg-primary/10 px-4 py-2 text-sm font-semibold text-primary hover:bg-primary/15">
           Back to reports
         </Link>
       </div>
     );
  }

  return (
    <div className="max-w-7xl mx-auto animate-in fade-in duration-500 pb-20">
      <div className="mb-8 flex flex-col md:flex-row justify-between md:items-end gap-4">
        <div>
          <h1 className="text-3xl font-bold text-textDefault flex items-center gap-3">
            <FileText className="text-primary"/> {reportConfig.title}
          </h1>
          <p className="mt-2 text-sm text-text2">
            {format(new Date(reportConfig.period_start), "MMM d, yyyy")} –{" "}
            {format(new Date(reportConfig.period_end), "MMM d, yyyy")} · by{" "}
            {reportConfig.authored_by?.full_name || "Unknown author"} ·{" "}
            {defects.length} defect{defects.length === 1 ? "" : "s"} included
          </p>
          <p className="mt-2">
            {reportConfig.status === "published" ? (
              <span className="bg-success/20 text-success border border-success/30 px-2 py-0.5 rounded font-bold font-mono text-xs">PUBLISHED</span>
            ) : (
              <span className="bg-warningDim text-warning border border-warning/30 px-2 py-0.5 rounded font-bold font-mono text-xs">DRAFT</span>
            )}
            <span className="ml-3 text-xs text-text3">
              Created {format(new Date(reportConfig.created_at), "MMM d, yyyy")}
            </span>
          </p>
        </div>

        <PDFDownloadLink
          document={<ReportDocument
             title={reportConfig.title}
             periodStart={reportConfig.period_start}
             periodEnd={reportConfig.period_end}
             authorName={reportConfig.authored_by?.full_name || "IMAT"}
             defects={defects}
          />}
          fileName={`IMAT_Report_${reportConfig.period_end}.pdf`}
          className="hidden px-6 py-3 bg-primary hover:brightness-110 text-white font-bold text-sm rounded-lg transition-colors lg:flex justify-center items-center gap-2"
        >
          {({ loading }) => (loading ? <span>Rendering...</span> : <><Download size={16}/> Download PDF</>)}
        </PDFDownloadLink>
      </div>

      {defects.length > 0 && (
        <div className="mb-6 rounded-xl border border-soft bg-bg2 p-5">
          <h2 className="text-sm font-bold uppercase tracking-wider text-textDefault">
            Defects in this report ({defects.length})
          </h2>
          <ul className="mt-3 space-y-2">
            {defects.map((defect) => (
              <li key={defect.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                <Link href={`/dashboard/defects/${defect.id}`} className="font-semibold text-primary hover:underline">
                  {defect.title}
                </Link>
                <span className="font-mono text-xs text-text3">{defect.id}</span>
                <span className="text-xs text-text3">{defect.status.replace(/_/g, " ")}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="bg-bg2 border border-soft rounded-xl overflow-hidden min-h-[420px] md:h-[800px] flex flex-col">
         <div className="p-3 bg-bg border-b border-soft flex items-center justify-between">
           <div className="text-xs font-mono text-text3">Read-only Archive Viewer</div>
         </div>

         {isNarrow ? (
           <div className="flex-grow bg-bg flex items-center justify-center p-6 text-center">
             <div className="max-w-md space-y-4">
               <div className="text-sm font-bold text-textDefault">Inline preview is not available on narrow screens.</div>
               <p className="text-sm text-text2">Open the report on a wider screen for preview, or download the PDF below.</p>
               <PDFDownloadLink
                 document={<ReportDocument 
                    title={reportConfig.title} 
                    periodStart={reportConfig.period_start} 
                    periodEnd={reportConfig.period_end} 
                    authorName={reportConfig.authored_by?.full_name || "IMAT"} 
                    defects={defects} 
                 />}
                 fileName={`IMAT_Report_${reportConfig.period_end}.pdf`}
                 className="inline-flex w-full justify-center px-4 py-3 bg-primary hover:brightness-110 text-white font-bold text-sm rounded-lg transition-colors"
               >
                 {({ loading }) => (loading ? <span>Preparing PDF...</span> : <span>Download PDF</span>)}
               </PDFDownloadLink>
             </div>
           </div>
         ) : (
           <div className="flex-grow bg-[#525659]">
             <PDFViewer width="100%" height="100%" className="border-none">
               <ReportDocument 
                  title={reportConfig.title} 
                  periodStart={reportConfig.period_start} 
                  periodEnd={reportConfig.period_end} 
                  authorName={reportConfig.authored_by?.full_name || "IMAT"} 
                  defects={defects} 
               />
             </PDFViewer>
           </div>
         )}
      </div>

      <BackLink href="/dashboard/reports" label="Reports" className="mt-6" />
    </div>
  );
}
