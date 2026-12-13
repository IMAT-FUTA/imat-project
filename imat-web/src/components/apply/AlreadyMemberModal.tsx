"use client";

import { useEffect, useState } from "react";
import { LogIn, Mail, X } from "lucide-react";
import Link from "next/link";

// "You're already a member" modal: when someone who is already a
// member (active, or accepted but not set up yet) submits the apply
// form, the server answers 409 "already_member" — instead of a bare
// error toast, they get this dialog with a way back in: sign in, or
// have a fresh setup email sent. The resend endpoint always answers
// { ok: true } whether or not an account exists, so the dialog never
// reveals whether an address is a member.
//
// Follows the ApplicationStatusLookup overlay pattern: centred panel
// over a dimmed backdrop, Escape/backdrop to close, page scroll locked
// while open.
export default function AlreadyMemberModal({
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
  const [sendError, setSendError] = useState<string | null>(null);

  // Fresh state each time the dialog opens.
  useEffect(() => {
    if (!open) return;
    setSent(false);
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

  const handleResend = async () => {
    setSending(true);
    setSendError(null);
    try {
      const response = await fetch("/api/auth/resend-invite", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data?.error || "Could not send the email. Please try again.");
      }
      setSent(true);
    } catch (error) {
      setSendError(error instanceof Error ? error.message : "Could not send the email. Please try again.");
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
      aria-labelledby="already-member-title"
    >
      <button
        type="button"
        aria-label="Close"
        onClick={onClose}
        className="absolute inset-0 bg-black/60 backdrop-blur-sm"
      />

      <div className="relative z-10 w-full max-w-md rounded-xl border border-borderDark bg-bg2 p-5 shadow-2xl shadow-black/40 sm:p-6">
        <div className="flex items-start justify-between gap-3">
          <h2 id="already-member-title" className="text-lg font-black text-textDefault">
            You&apos;re already a member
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
          This email already belongs to a member — you don&apos;t need to apply again.
        </p>
        <p className="mt-2 text-sm text-text2">
          If you were accepted but never set a password, the setup email lets you create one.
        </p>

        {sent ? (
          <p className="mt-4 rounded-lg border border-success/30 bg-success/10 px-4 py-3 text-sm text-textDefault">
            Check your inbox for the setup email — it was sent to {email}.
          </p>
        ) : (
          <>
            {sendError ? (
              <p role="alert" className="mt-4 rounded-lg border border-danger/30 bg-danger/10 px-4 py-3 text-sm text-textDefault">
                {sendError}
              </p>
            ) : null}
            <div className="mt-5 flex flex-col gap-3 sm:flex-row">
              <Link
                href="/login"
                className="inline-flex flex-1 items-center justify-center gap-2 rounded-lg bg-primary px-5 py-3 font-bold text-white transition-colors hover:brightness-110"
              >
                <LogIn size={16} aria-hidden />
                Sign in
              </Link>
              <button
                type="button"
                onClick={handleResend}
                disabled={sending}
                className="inline-flex flex-1 items-center justify-center gap-2 rounded-lg border border-soft bg-bg3 px-5 py-3 font-bold text-textDefault transition-colors hover:border-text3 disabled:cursor-not-allowed disabled:opacity-70"
              >
                <Mail size={16} aria-hidden />
                {sending ? "Sending…" : "Send me a new setup email"}
              </button>
            </div>
          </>
        )}

        {sent ? (
          <div className="mt-5">
            <Link
              href="/login"
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-primary px-5 py-3 font-bold text-white transition-colors hover:brightness-110"
            >
              <LogIn size={16} aria-hidden />
              Sign in
            </Link>
          </div>
        ) : null}
      </div>
    </div>
  );
}
