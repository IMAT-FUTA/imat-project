"use client";

import { History, X } from "lucide-react";
import { formatDraftTime } from "@/lib/drafts";

/**
 * "Resume your draft from HH:MM — Discard" banner (retention audit TOP 5 #2).
 * Shown when a form has a saved localStorage draft; Resume applies it,
 * Discard throws it away. Never auto-applies.
 */
export default function DraftResumeBanner({
  savedAt,
  onResume,
  onDiscard,
}: {
  savedAt: number;
  onResume: () => void;
  onDiscard: () => void;
}) {
  return (
    <div
      role="status"
      className="flex flex-wrap items-center gap-3 rounded-xl border border-warning/40 bg-warning/10 px-4 py-3 text-sm"
    >
      <History size={16} className="shrink-0 text-warning" />
      <p className="min-w-0 flex-1 text-textDefault">
        <span className="font-semibold">Unsaved draft from {formatDraftTime(savedAt)}.</span>{" "}
        <span className="text-text2">Resume it, or discard it to start fresh.</span>
      </p>
      <div className="flex shrink-0 gap-2">
        <button
          type="button"
          onClick={onResume}
          className="rounded-lg bg-primary px-3 py-1.5 text-xs font-bold text-white transition-colors hover:brightness-110"
        >
          Resume draft
        </button>
        <button
          type="button"
          onClick={onDiscard}
          className="inline-flex items-center gap-1 rounded-lg border border-soft bg-bg px-3 py-1.5 text-xs font-semibold text-text3 transition-colors hover:text-textDefault"
        >
          <X size={13} /> Discard
        </button>
      </div>
    </div>
  );
}
