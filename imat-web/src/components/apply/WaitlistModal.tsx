"use client";

import { useEffect, useState } from "react";
import { ArrowUp, X } from "lucide-react";

// "You're on the waitlist" modal: when a waitlisted applicant submits
// the apply form again, the server answers 409 "waitlisted" — instead
// of a bare error toast (and instead of a second application), they
// get this dialog with a way to ask to move up: one tap sends the
// request, which lands as a message under their own application card
// on the dashboard, where reviewers see it. No new application is
// ever created from this dialog.
//
// Follows the AlreadyMemberModal overlay pattern: centred panel over a
// dimmed backdrop, Escape/backdrop to close, page scroll locked while
// open.
export default function WaitlistModal({
  open,
  email,
  onClose,
}: {
  open: boolean;
  email: string;
  onClose: () => void;
}) {
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [alreadyRequested, setAlreadyRequested] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);

  // Fresh state each time the dialog opens.
  useEffect(() => {
    if (!open) return;
    setSent(false);
    setAlreadyRequested(false);
    setSendError(null);
    setSending(false);
  }, [open ]);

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

  const handleRequest = async () => {
    setSending(true);
    setSendError(null);
    try {
      const response = await fetch("/api/apply/waitlist-request", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data?.error || "Could not send your request. Please try again.");
      }
      if (data?.alreadyRequested) {
        setAlreadyRequested(true);
      } else {
        setSent(true);
      }
    } catch (error) {
      setSendError(error instanceof Error ? error.message : "Could not send your request. Please try again.");
    } finally {
      setSending(false);
    }
  };

  if (!open) {
    return null;
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="waitlist-title"
    >
      <button
        type="button"
        aria-label="Close"
        onClick={onClose}
        className="absolute inset-0 bg-black/60 backdrop-blur-sm"
      />

      <div className="relative z-10 w-full max-w-md rounded-xl border border-borderDark bg-bg2 p-5 shadow-2xl shadow-black/40 sm:p-6">
        <div className="flex items-start justify-between gap-3">
          <h2 id="waitlist-title" className="text-lg font-black text-textDefault">
            You&apos;re on the waitlist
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
          Your application is already on the waitlist — the board will contact you if a place opens up.
          You don&apos;t need to apply again.
        </p>

        {sent || alreadyRequested ? (
          <p className="mt-4 rounded-lg border border-success/30 bg-success/10 px-4 py-3 text-sm text-textDefault">
            {alreadyRequested
              ? "You already asked to move up — the board can see your request on your application."
              : "Request sent — the board can see it on your application and will get back to you if a place opens up."}
          </p>
        ) : (
          <>
            {sendError ? (
              <p role="alert" className="mt-4 rounded-lg border border-danger/30 bg-danger/10 px-4 py-3 text-sm text-textDefault">
                {sendError}
              </p>
            ) : null}
            <p className="mt-2 text-sm text-text2">
              If a place opens up soon, you can ask the board to move you up the waitlist.
            </p>
            <div className="mt-5">
              <button
                type="button"
                onClick={handleRequest}
                disabled={sending}
                className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-primary px-5 py-3 font-bold text-white transition-colors hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-70"
              >
                <ArrowUp size={16} aria-hidden />
                {sending ? "Sending…" : "Request to move up the waitlist"}
              </button>
            </div>
          </>
        )}

        <p className="mt-4 text-xs text-text3">
          You can check your status anytime from the status checker on this page.
        </p>
      </div>
    </div>
  );
}
