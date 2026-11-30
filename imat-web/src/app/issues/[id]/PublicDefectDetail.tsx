"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Camera, Check, Clock, Copy, History, ImageOff, MapPin, Ruler, Trash2, X } from "lucide-react";
import Link from "next/link";
import { formatDistanceToNow } from "date-fns";
import { toast } from "react-hot-toast";
import { Breadcrumbs } from "@/components/layout/Breadcrumbs";
import BackLink from "@/components/layout/BackLink";
import DefectStatusBadge from "@/components/defects/DefectStatusBadge";
import { publicStatusMeta } from "@/lib/defects";
import { clearTrackedReport, markTrackedReportSeen, readTrackedReport, type TrackedReport } from "@/lib/trackedReport";
import { isWithinReporterDeleteWindow } from "@/lib/defectDeleteWindow";
import ConfirmDialog from "@/components/ui/ConfirmDialog";
import DefectTimeline, { type TimelineEntry } from "@/components/defects/DefectTimeline";
import ShareButton from "@/components/ui/ShareButton";
import optimizeCloudinaryUrl from "@/lib/cloudinary";
import DirectionsButton from "@/components/directions/DirectionsButton";
import { locationSourceLabel } from "@/lib/landmarks";
import PublicComments from "@/components/defects/PublicComments";

// Public read-only defect detail view. Shows only public information:
// no severity numbers, no officer assignments, no internal notes.
export type PublicDefect = {
  id: string;
  title: string;
  description: string;
  category: string;
  defect_type: string;
  affected_area_sqm: number | null;
  status: string;
  created_at: string;
  photos: string[] | null;
  location_lat: number | null;
  location_lng: number | null;
  location_source: "gps" | "map_pick" | null;
  campus_zone_id: string | null;
  campus_zones: { name: string } | null;
};

export type LinkedEvidence = {
  id: string;
  title: string;
  description: string;
  before_image_url: string;
  after_image_url: string | null;
  before_caption?: string | null;
  after_caption?: string | null;
};

function getStatusBadge(status: string) {
  return <DefectStatusBadge status={status} />;
}

export type Neighbour = { id: string; title: string };

export default function PublicDefectDetail({
  defect,
  linkedEvidence,
  history,
  prev,
  next,
  moreInZone,
}: {
  defect: PublicDefect;
  linkedEvidence: LinkedEvidence[];
  history: TimelineEntry[];
  prev: Neighbour | null;
  next: Neighbour | null;
  moreInZone: Neighbour[];
}) {
  const canonicalUrl =
    typeof window !== "undefined" ? `${window.location.origin}/issues/${defect.id}` : `/issues/${defect.id}`;

  const router = useRouter();

  // Reporter self-delete (10-minute window): the visitor's own report is
  // recognised from the tracked report stored on this device. The button
  // only shows while the stored delete token matches this defect and the
  // defect is still inside its 10 minutes; the server enforces both.
  const [tracked, setTracked] = useState<TrackedReport | null>(null);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [deletingReport, setDeletingReport] = useState(false);
  const canDeleteReport =
    tracked !== null &&
    tracked.id === defect.id &&
    tracked.deleteToken !== null &&
    isWithinReporterDeleteWindow(defect.created_at);
  // Re-render every 30s while the button is up, so it disappears when
  // the 10 minutes run out.
  const [, setNowTick] = useState(0);
  useEffect(() => {
    if (!canDeleteReport) return;
    const timer = window.setInterval(() => setNowTick((t) => t + 1), 30_000);
    return () => window.clearInterval(timer);
  }, [canDeleteReport]);

  const deleteReport = async () => {
    if (!tracked?.deleteToken) return;
    setDeletingReport(true);
    try {
      const res = await fetch(`/api/defects/${encodeURIComponent(defect.id)}`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ deleteToken: tracked.deleteToken }),
      });
      const json = (await res.json().catch(() => null)) as { error?: string } | null;
      if (!res.ok) {
        toast.error(json?.error ?? "Failed to delete the report.");
        return;
      }
      clearTrackedReport();
      setConfirmDeleteOpen(false);
      toast.success("Report deleted.");
      router.push("/issues");
    } catch {
      toast.error("Failed to delete the report.");
    } finally {
      setDeletingReport(false);
    }
  };

  // "Status changed since you last looked" (retention audit TOP 5 #4) —
  // only for the visitor's own remembered report. First view of the
  // detail page records the status silently; a later visit with a
  // different status shows the banner until dismissed, which records
  // the new status so it does not reappear.
  const [statusChange, setStatusChange] = useState<{ from: string; to: string } | null>(null);
  // One tap on the DEF-ID copies it, instead of selecting mono text.
  const [copiedId, setCopiedId] = useState(false);
  const copyDefectId = async () => {
    try {
      await navigator.clipboard.writeText(defect.id);
      setCopiedId(true);
      window.setTimeout(() => setCopiedId(false), 2000);
    } catch {
      // Clipboard unavailable — the ID is still visible text to copy by hand.
    }
  };
  useEffect(() => {
    const trackedReport = readTrackedReport();
    setTracked(trackedReport);
    if (!trackedReport || trackedReport.id !== defect.id) return;
    if (trackedReport.lastSeenStatus === null) {
      markTrackedReportSeen(defect.id, defect.status);
      return;
    }
    if (trackedReport.lastSeenStatus !== defect.status) {
      setStatusChange({ from: trackedReport.lastSeenStatus, to: defect.status });
    }
  }, [defect.id, defect.status]);

  return (
    <div className="mx-auto min-h-screen max-w-4xl px-4 py-12 sm:px-6">
      <BackLink href="/issues" label="Issue Tracker" className="mb-4" />
      <Breadcrumbs
        items={[{ label: "Issue Tracker", href: "/issues" }, { label: defect.id }]}
        className="mb-8"
      />

      {statusChange && (
        <div role="status" className="mb-6 flex items-start gap-3 rounded-lg border border-warning/40 bg-warning/10 p-4 text-sm text-textDefault">
          <div className="min-w-0 flex-1">
            <strong className="block font-black">Status changed since you last looked</strong>
            <span className="text-text2">
              Your report {defect.id} moved from{" "}
              <strong className="text-textDefault">{publicStatusMeta(statusChange.from).label}</strong>{" "}
              to{" "}
              <strong className="text-textDefault">{publicStatusMeta(statusChange.to).label}</strong>.
            </span>
          </div>
          <button
            type="button"
            onClick={() => {
              markTrackedReportSeen(defect.id, defect.status);
              setStatusChange(null);
            }}
            className="shrink-0 rounded-md p-1 text-text3 transition-colors hover:text-textDefault"
            aria-label="Dismiss status change notice"
          >
            <X size={16} />
          </button>
        </div>
      )}

      <div className="card overflow-hidden">
        <div className="border-b border-soft p-5 sm:p-7">
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <span className="rounded border border-soft bg-bg px-2 py-1 font-mono text-[10px] font-bold uppercase tracking-wider text-text3">
              {defect.id}
            </span>
            <button
              type="button"
              onClick={copyDefectId}
              className="inline-flex items-center gap-1 rounded border border-soft bg-bg px-2 py-1 text-[10px] font-bold text-text2 transition-colors hover:border-primary hover:text-primary"
              aria-label="Copy issue ID"
            >
              {copiedId ? <Check size={12} /> : <Copy size={12} />}
              {copiedId ? "Copied" : "Copy ID"}
            </button>
            {getStatusBadge(defect.status)}
            <span className="rounded border border-soft bg-bg px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-text2">
              {defect.category}
            </span>
            <span className="ml-auto">
              <ShareButton url={canonicalUrl} title={defect.title} text={defect.description} />
            </span>
          </div>
          <h1 className="text-2xl font-black leading-tight text-textDefault sm:text-3xl">
            {defect.title}
          </h1>
          <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-text3">
            <span className="inline-flex items-center gap-1.5">
              <MapPin size={13} /> {defect.campus_zones?.name || "Unspecified zone"}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Clock size={13} /> Reported {formatDistanceToNow(new Date(defect.created_at), { addSuffix: true })}
            </span>
            <span>Type: {defect.defect_type}</span>
            {defect.affected_area_sqm ? (
              <span className="inline-flex items-center gap-1.5">
                <Ruler size={13} /> Affected area: {defect.affected_area_sqm} m²
              </span>
            ) : null}
          </div>
          {defect.location_lat !== null && defect.location_lng !== null && (
            <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
              <span className="text-text3">{locationSourceLabel(defect.location_source)}</span>
              <DirectionsButton
                lat={defect.location_lat}
                lng={defect.location_lng}
                label={defect.title}
                className="font-bold text-primary hover:underline"
              >
                Get directions →
              </DirectionsButton>
              <Link href={`/map?defect=${encodeURIComponent(defect.id)}`} className="font-semibold text-text2 hover:text-primary hover:underline">
                View on campus map
              </Link>
            </div>
          )}
        </div>

        <div className="space-y-8 p-5 sm:p-7">
          <div>
            <h2 className="mb-3 text-xs font-mono uppercase tracking-wider text-text3">
              What was reported
            </h2>
            <p className="whitespace-pre-wrap text-sm leading-relaxed text-text2 sm:text-base">
              {defect.description}
            </p>
          </div>

          <div>
            <h2 className="mb-3 flex items-center gap-2 text-xs font-mono uppercase tracking-wider text-text3">
              <Camera size={14} /> Photographic evidence
            </h2>
            {defect.photos && defect.photos.length > 0 ? (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                {defect.photos.map((url, i) => (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    key={i}
                    src={url.includes("res.cloudinary.com") ? optimizeCloudinaryUrl(url, { width: 900 }) : url}
                    alt={`Evidence ${i + 1} for ${defect.title}`}
                    className="aspect-video w-full rounded-lg border border-soft object-cover"
                  />
                ))}
              </div>
            ) : (
              <div className="flex items-center justify-center gap-2 rounded-lg border border-dashed border-soft bg-bg p-8 text-sm italic text-text3">
                <ImageOff size={16} /> No photos were attached to this report.
              </div>
            )}
          </div>

          {linkedEvidence.length > 0 && (
            <div>
              <h2 className="mb-3 flex items-center gap-2 text-xs font-mono uppercase tracking-wider text-text3">
                <Camera size={14} /> Repair evidence
              </h2>
              <div className="space-y-3">
                {linkedEvidence.map((item) => (
                  // The card stacks on phones (thumbnails on top, text
                  // below) so nothing runs off the right edge at ~390px;
                  // side by side again from sm up.
                  <Link
                    key={item.id}
                    href={`/evidence#evidence-${item.id}`}
                    className="flex flex-col gap-3 rounded-lg border border-soft bg-bg p-3 transition-colors hover:border-accent/50 sm:flex-row sm:items-center"
                  >
                    <span className="flex shrink-0 gap-1.5">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={item.before_image_url.includes("res.cloudinary.com") ? optimizeCloudinaryUrl(item.before_image_url, { width: 160 }) : item.before_image_url}
                        alt={`${item.title} before`}
                        className="h-12 w-16 rounded-md border border-soft object-cover"
                      />
                      {item.after_image_url ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={item.after_image_url.includes("res.cloudinary.com") ? optimizeCloudinaryUrl(item.after_image_url, { width: 160 }) : item.after_image_url}
                          alt={`${item.title} after`}
                          className="h-12 w-16 rounded-md border border-soft object-cover"
                        />
                      ) : (
                        <span className="flex h-12 w-16 items-center justify-center rounded-md border border-dashed border-soft bg-bg3 text-center text-[10px] text-text3">
                          After pending
                        </span>
                      )}
                    </span>
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-bold text-textDefault">{item.title}</span>
                      <span className="block truncate text-xs text-text2">{item.description}</span>
                      <span className="mt-0.5 block text-xs font-semibold text-accent">View in the evidence gallery →</span>
                    </span>
                  </Link>
                ))}
              </div>
            </div>
          )}

          <div>
            <h2 className="mb-3 flex items-center gap-2 text-xs font-mono uppercase tracking-wider text-text3">
              <History size={14} /> Status history
            </h2>
            <DefectTimeline
              entries={history}
              createdAt={defect.created_at}
              reporterName={null}
              showDetails={false}
            />
          </div>

          <PublicComments defectId={defect.id} />

          <div className="flex flex-col gap-3 sm:flex-row">
            <Link
              href={`/report?category=${encodeURIComponent(defect.category)}${defect.campus_zone_id ? `&zone=${encodeURIComponent(defect.campus_zone_id)}` : ""}&title=${encodeURIComponent(defect.title)}`}
              className="btn btn-accent w-full sm:w-auto"
            >
              Report a similar issue
            </Link>
            <Link href="/issues" className="btn btn-outline w-full sm:w-auto">
              View all issues
            </Link>
            {canDeleteReport ? (
              <button
                type="button"
                onClick={() => setConfirmDeleteOpen(true)}
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-danger/40 bg-danger/10 px-4 py-2 text-sm font-bold text-danger transition-colors hover:bg-danger/15 sm:w-auto"
              >
                <Trash2 size={14} /> Delete this report
              </button>
            ) : null}
          </div>
          {canDeleteReport ? (
            <p className="mt-2 text-xs text-text3">
              This is your report — you can delete it within 10 minutes of submitting it. After that, only an IMAT admin can remove it.
            </p>
          ) : null}
        </div>
      </div>

      {/* Previous / Next in the tracker's default order (newest first),
          then more from the same zone — the page used to end at
          "View all issues" with nowhere else to go. */}
      {(prev || next) && (
        <nav aria-label="Browse issues" className="mt-6 flex flex-col gap-3 sm:flex-row sm:justify-between">
          {prev ? (
            <Link
              href={`/issues/${prev.id}`}
              className="rounded-lg border border-soft bg-bg2 px-4 py-3 text-sm font-semibold text-textDefault transition-colors hover:border-primary hover:text-primary"
            >
              ← Previous issue
              <span className="mt-0.5 block truncate text-xs font-normal text-text3">{prev.title}</span>
            </Link>
          ) : (
            <span />
          )}
          {next ? (
            <Link
              href={`/issues/${next.id}`}
              className="rounded-lg border border-soft bg-bg2 px-4 py-3 text-sm font-semibold text-textDefault transition-colors hover:border-primary hover:text-primary sm:text-right"
            >
              Next issue →
              <span className="mt-0.5 block truncate text-xs font-normal text-text3">{next.title}</span>
            </Link>
          ) : (
            <span />
          )}
        </nav>
      )}

      {moreInZone.length > 0 && (
        <section aria-label={`More issues in ${defect.campus_zones?.name ?? "this zone"}`} className="mt-8">
          <h2 className="mb-3 text-xs font-mono uppercase tracking-wider text-text3">
            More in {defect.campus_zones?.name ?? "this zone"}
          </h2>
          <ul className="space-y-3">
            {moreInZone.map((item) => (
              <li key={item.id}>
                <Link
                  href={`/issues/${item.id}`}
                  className="block rounded-lg border border-soft bg-bg2 px-4 py-3 text-sm font-semibold text-textDefault transition-colors hover:border-primary hover:text-primary"
                >
                  {item.title}
                  <span className="mt-0.5 block font-mono text-xs font-normal text-text3">{item.id}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      <ConfirmDialog
        open={confirmDeleteOpen}
        title="Delete this report?"
        description="This permanently removes the report from the tracker and the map, along with any comments on it. You can only delete it yourself within 10 minutes of submitting — after that, only an IMAT admin can remove it."
        confirmLabel="Yes, delete"
        busy={deletingReport}
        onConfirm={() => void deleteReport()}
        onClose={() => setConfirmDeleteOpen(false)}
      />
    </div>
  );
}
