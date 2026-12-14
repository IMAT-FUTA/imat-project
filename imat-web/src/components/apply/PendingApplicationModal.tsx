"use client";

import { useEffect } from "react";
import { X } from "lucide-react";

// "Still under review" modal: when someone whose application is still
// waiting (submitted / under review) submits the apply form again, the
// server answers 409 "pending_application" — instead of a small error
// toast, they get this dialog telling them plainly that their
// application is still being looked at, with the reference to quote if
// they ask. No new application is created.
//
// Follows the AlreadyMemberModal overlay pattern: centred panel over a
// dimmed backdrop, Escape/backdrop to close, page scroll locked while
// open.
export default function PendingApplicationModal({
  open,
  reference,
  onClose,
}: {
  open: boolean;
  reference: string;
  onClose: () => void;
}) {
  // While the dialog is open: Escape closes it and the page behind
  // doesn't scroll.
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKeyDown);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = previousOverflow;
    };
  }, [open, onClose]);

  if (!open) {
    return null;
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="pending-application-title"
    >
      <button
        type="button"
        aria-label="Close"
        onClick={onClose}
        className="absolute inset-0 bg-black/60 backdrop-blur-sm"
      />

      <div className="relative z-10 w-full max-w-md rounded-xl border border-borderDark bg-bg2 p-5 shadow-2xl shadow-black/40 sm:p-6">
        <div className="flex items-start justify-between gap-3">
          <h2 id="pending-application-title" className="text-lg font-black text-textDefault">
            Your application is still under review
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-soft text-text3 transition-colors hover:border-text3 hover:text-textDefault"
            aria-label="Close"
          >
            <X size={14} />
          </button>
        </div>

        <p className="mt-2 text-sm text-text2">
          You already have an application waiting — the board is still looking at it, so you don&apos;t
          need to apply again.
        </p>
        {reference ? (
          <p className="mt-4 rounded-lg border border-soft bg-bg3 px-4 py-3 text-sm text-textDefault">
            Your reference number: <span className="font-mono font-bold">{reference}</span>
            <span className="block text-xs text-text3">Keep it — quote it if you ever ask about your application.</span>
          </p>
        ) : null}
        <p className="mt-4 text-xs text-text3">
          You can check your status anytime from the status checker on this page.
        </p>
      </div>
    </div>
  );
}
