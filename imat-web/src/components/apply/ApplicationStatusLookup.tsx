"use client";

import { useEffect, useRef, useState, FormEvent } from "react";
import { Search, X } from "lucide-react";
import { toRoleLabel } from "@/lib/roleHierarchy";

// "Check your application status" (retention audit batch 6): the
// reference number is shown once on the success screen and afterwards
// there is nowhere to use it — this is that place. Reference + the email
// applied with, nothing else leaves the browser.
//
// The lookup lives in a modal, not on the page: the old full card sat
// above the form and pushed it below the fold. On the page there is now
// only a one-line "Already applied?" button; the form and result open
// centred in a dialog, following the ConfirmDialog overlay pattern.
const STATUS_COPY: Record<string, { label: string; note: string }> = {
  submitted: {
    label: "Submitted",
    note: "Your application is waiting for review — the board will email you the decision.",
  },
  under_review: {
    label: "Under review",
    note: "The board is reviewing your application right now.",
  },
  accepted: {
    label: "Accepted",
    note: "Welcome to IMAT! Check your email for your invite link — it is valid for 24 hours.",
  },
  waitlisted: {
    label: "Waitlisted",
    note: "You're on the waitlist — the board will contact you if a place opens up.",
  },
  rejected: {
    label: "Not accepted",
    note: "You can apply again in a future intake.",
  },
};

type LookupResult = {
  status: string;
  role: string;
  submittedAt: string;
  applicantName: string;
};

export default function ApplicationStatusLookup({ initialReference = "" }: { initialReference?: string }) {
  const [reference, setReference] = useState(initialReference);
  const [email, setEmail] = useState("");
  const [checking, setChecking] = useState(false);
  const [result, setResult] = useState<LookupResult | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [open, setOpen] = useState(false);
  const referenceRef = useRef<HTMLInputElement | null>(null);

  const handleCheck = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setChecking(true);
    setResult(null);
    setNotFound(false);
    try {
      const response = await fetch("/api/applications/lookup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reference, email }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        setNotFound(true);
        return;
      }
      if (data?.found) {
        setResult({
          status: data.status,
          role: data.role,
          submittedAt: data.submittedAt,
          applicantName: data.applicantName,
        });
      } else {
        setNotFound(true);
      }
    } catch {
      setNotFound(true);
    } finally {
      setChecking(false);
    }
  };

  // While the dialog is open: Escape closes it, the page behind doesn't
  // scroll, and the reference field gets focus.
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("keydown", onKeyDown);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    referenceRef.current?.focus();
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = previousOverflow;
    };
  }, [open]);

  const copy = result ? STATUS_COPY[result.status] ?? { label: result.status, note: "" } : null;

  return (
    <>
      <div className="mb-5 text-center">
        <p className="mb-2 text-sm text-text3">Already applied?</p>
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-primary px-5 py-3 font-bold text-white transition-colors hover:brightness-110 sm:w-auto"
        >
          <Search size={16} aria-hidden />
          Check your application status
        </button>
      </div>

      {open && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="status-modal-title"
        >
          <button
            type="button"
            aria-label="Close status check"
            onClick={() => setOpen(false)}
            className="absolute inset-0 bg-black/60 backdrop-blur-sm"
          />

          <div
            id="check-status"
            className="relative z-10 max-h-[90vh] w-full max-w-md overflow-y-auto rounded-xl border border-borderDark bg-bg2 p-5 shadow-2xl shadow-black/40 sm:p-6"
          >
            <div className="flex items-start justify-between gap-3">
              <h2 id="status-modal-title" className="text-lg font-black text-textDefault">
                Check your application status
              </h2>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-soft text-text3 transition-colors hover:border-text3 hover:text-textDefault"
                aria-label="Close"
              >
                <X size={14} />
              </button>
            </div>
            <p className="mt-1 text-sm text-text3">
              Enter the reference number from your confirmation and the email you applied with.
            </p>
            <form onSubmit={handleCheck} className="mt-4 space-y-3">
              <div>
                <label htmlFor="status-reference" className="mb-1 block text-sm font-bold text-textDefault">
                  Reference number
                </label>
                <input
                  ref={referenceRef}
                  id="status-reference"
                  type="text"
                  value={reference}
                  onChange={(e) => setReference(e.target.value.toUpperCase())}
                  placeholder="IMAT-XXXXXXXX"
                  autoComplete="off"
                  className="field font-mono uppercase"
                />
              </div>
              <div>
                <label htmlFor="status-email" className="mb-1 block text-sm font-bold text-textDefault">
                  Email you applied with
                </label>
                <input
                  id="status-email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="youremail@gmail.com"
                  autoComplete="email"
                  className="field"
                />
              </div>
              <button
                type="submit"
                disabled={checking}
                className="w-full rounded-lg bg-primary px-5 py-3 font-bold text-white transition-colors hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-70"
              >
                {checking ? "Checking…" : "Check status"}
              </button>
            </form>

            {notFound && (
              <p className="mt-4 rounded-lg border border-danger/30 bg-danger/10 px-4 py-3 text-sm text-textDefault">
                We couldn&apos;t find an application with that reference number and email — check both and try again.
              </p>
            )}

            {result && copy && (
              <div className="mt-4 rounded-lg border border-primary/25 bg-primary/10 px-4 py-3">
                <p className="text-sm text-textDefault">
                  <span className="font-bold">{result.applicantName}</span> — your application is{" "}
                  <span className="font-black text-primary">{copy.label}</span>.
                </p>
                <p className="mt-1 text-sm text-text2">{copy.note}</p>
                <p className="mt-1 text-xs text-text3">
                  Applied for {toRoleLabel(result.role)} · Submitted{" "}
                  {new Date(result.submittedAt).toLocaleDateString(undefined, {
                    day: "numeric",
                    month: "short",
                    year: "numeric",
                  })}
                </p>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}
