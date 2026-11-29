"use client";

import { useState } from "react";
import Link from "next/link";
import { Link2 } from "lucide-react";
import { formatDistanceToNow } from "date-fns";
import DefectStatusBadge from "@/components/defects/DefectStatusBadge";
import { EvidenceImageSlot } from "@/components/evidence/EvidenceGalleryGrid";
import type { BoardChip } from "@/lib/defects";

/** Homepage board is evidence only — one item per published repair record. */
export type BoardItem = {
  key: string;
  title: string;
  description: string;
  chip: Exclude<BoardChip, "All"> | null;
  date: string;
  beforeImage: string | null;
  afterImage: string | null;
  beforeCaption?: string | null;
  afterCaption?: string | null;
  href: string;
  /** Raw defect status, or "resolved" / "assessed" for evidence items. */
  status: string;
  ticketLabel: string;
  linkedDefect?: { id: string; title: string } | null;
};

/** Same ticket code the evidence gallery uses: category prefix + id suffix. */
export function evidenceTicketLabel(category: string, id: string): string {
  const prefix = (category || "GEN").slice(0, 3).toUpperCase();
  const suffix = id.replace(/-/g, "").slice(-4).toUpperCase() || "0000";
  return `#${prefix}-${suffix}`;
}

function BoardCard({ item }: { item: BoardItem }) {
  // The description can be expanded in place: the card used to clamp it
  // to 2 lines with no way to read the rest from the homepage. The
  // toggle lives outside the link below (a button inside a link is
  // invalid HTML), so the card is an <article> with the link wrapping
  // only the images + title.
  const [expanded, setExpanded] = useState(false);
  const isLong = item.description.trim().length > 180;
  return (
    <article className="ticket-card card-hover overflow-hidden rounded-lg">
      <Link href={item.href} className="group block">
        {/* Before/after pair — the whole point of evidence. Both slots always
            render side by side (with labels, and the "After image pending"
            placeholder when no after image exists yet), so the pair stays
            visible on phones too — never a single hero image. */}
        <div className="p-4 pb-0">
          <div className="grid grid-cols-2 gap-3">
            <EvidenceImageSlot
              label="Before"
              src={item.beforeImage}
              alt={`${item.title} before`}
              placeholder="Before image missing"
              caption={item.beforeCaption}
            />
            <EvidenceImageSlot
              label="After"
              src={item.afterImage}
              alt={`${item.title} after`}
              placeholder="After image pending"
              caption={item.afterCaption}
            />
          </div>
        </div>

        <div className="p-4 pb-0">
          <div className="mb-2.5 flex flex-wrap items-center gap-2">
            <span className="rounded border border-borderDark bg-bg px-2 py-1 font-mono text-[10px] font-black uppercase tracking-[0.16em] text-text3">
              {item.ticketLabel}
            </span>
            <DefectStatusBadge status={item.status} className="!px-2 !py-1 !text-[10px]" />
          </div>

          <h3 className="line-clamp-2 text-base font-black leading-snug text-textDefault transition-colors group-hover:text-accent">
            {item.title}
          </h3>
        </div>
      </Link>

      <div className="p-4 pt-2">
        <p
          className={
            expanded
              ? "whitespace-pre-wrap text-sm leading-relaxed text-text2"
              : "whitespace-pre-wrap line-clamp-2 text-sm leading-relaxed text-text2"
          }
        >
          {item.description}
        </p>
        {isLong ? (
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="mt-1.5 text-xs font-semibold text-primary hover:underline"
            aria-expanded={expanded}
          >
            {expanded ? "Show less" : "Read more"}
          </button>
        ) : null}

        {item.linkedDefect && (
          <p className="mt-3 flex items-center gap-1.5 text-xs font-semibold text-primary">
            <Link2 size={12} className="shrink-0" />
            <Link href={`/issues/${item.linkedDefect.id}`} className="min-w-0 truncate hover:underline" title={`Linked issue ${item.linkedDefect.id}`}>
              Linked issue: {item.linkedDefect.title}
            </Link>
          </p>
        )}

        <div className="mt-3 flex flex-wrap gap-x-3 gap-y-1 border-t border-borderDark pt-3 text-[11px] font-mono uppercase tracking-wider text-text3">
          <span>{item.chip ?? "General"}</span>
          <span>{formatDistanceToNow(new Date(item.date), { addSuffix: true })}</span>
        </div>
      </div>
    </article>
  );
}

export default function BoardGrid({ items }: { items: BoardItem[] }) {
  return (
    <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
      {items.map((item) => (
        <BoardCard key={item.key} item={item} />
      ))}
    </div>
  );
}
