"use client";

import { Camera, Clock, History, ImageOff, MapPin, Ruler } from "lucide-react";
import Link from "next/link";
import { formatDistanceToNow } from "date-fns";
import { Breadcrumbs } from "@/components/layout/Breadcrumbs";
import DefectStatusBadge from "@/components/defects/DefectStatusBadge";
import DefectTimeline, { type TimelineEntry } from "@/components/defects/DefectTimeline";
import ShareButton from "@/components/ui/ShareButton";
import optimizeCloudinaryUrl from "@/lib/cloudinary";
import { googleMapsDirectionsUrl, navigatorDirectionsUrl } from "@/lib/directions";
import { locationSourceLabel } from "@/lib/landmarks";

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

export default function PublicDefectDetail({
  defect,
  linkedEvidence,
  history,
}: {
  defect: PublicDefect;
  linkedEvidence: LinkedEvidence[];
  history: TimelineEntry[];
}) {
  const canonicalUrl =
    typeof window !== "undefined" ? `${window.location.origin}/issues/${defect.id}` : `/issues/${defect.id}`;
  return (
    <div className="mx-auto min-h-screen max-w-4xl px-4 py-12 sm:px-6">
      <Breadcrumbs className="mb-8" />

      <div className="card overflow-hidden">
        <div className="border-b border-soft p-5 sm:p-7">
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <span className="rounded border border-soft bg-bg px-2 py-1 font-mono text-[10px] font-bold uppercase tracking-wider text-text3">
              {defect.id}
            </span>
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
              <a
                href={navigatorDirectionsUrl(defect.location_lat, defect.location_lng, defect.title)}
                target="_blank"
                rel="noreferrer"
                className="font-bold text-primary hover:underline"
              >
                Get directions →
              </a>
              <a
                href={googleMapsDirectionsUrl(defect.location_lat, defect.location_lng)}
                target="_blank"
                rel="noreferrer"
                className="font-semibold text-text2 hover:text-primary hover:underline"
              >
                Google Maps
              </a>
              <Link href="/map" className="font-semibold text-text2 hover:text-primary hover:underline">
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
          </div>
        </div>
      </div>
    </div>
  );
}
