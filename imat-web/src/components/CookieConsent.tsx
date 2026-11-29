"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Cookie } from "lucide-react";

export const COOKIE_CONSENT_KEY = "imat_cookie_consent";
export type CookieConsentChoice = "accepted" | "declined";

/** First-visit cookie banner. The choice is stored in localStorage; the
 * footer "Cookie settings" link re-opens the banner by dispatching
 * `imat:open-cookie-settings`. Analytics only loads when the visitor
 * accepts (see AnalyticsGate). The sign-in session and the Turnstile
 * spam check are needed for the site to work, so they are not gated. */
export default function CookieConsent() {
  const [visible, setVisible] = useState(false);

  const open = useCallback(() => setVisible(true), []);

  useEffect(() => {
    try {
      if (window.localStorage.getItem(COOKIE_CONSENT_KEY) === null) {
        setVisible(true);
      }
    } catch {
      setVisible(true);
    }
    window.addEventListener("imat:open-cookie-settings", open);
    return () => window.removeEventListener("imat:open-cookie-settings", open);
  }, [open]);

  const choose = (choice: CookieConsentChoice) => {
    try {
      window.localStorage.setItem(COOKIE_CONSENT_KEY, choice);
    } catch {
      // Storage unavailable — the banner will show again next visit.
    }
    setVisible(false);
    window.dispatchEvent(new Event("imat:cookie-consent-changed"));
  };

  if (!visible) return null;

  return (
    <div
      role="dialog"
      aria-live="polite"
      aria-label="Cookie consent"
      className="fixed inset-x-3 bottom-3 z-50 mx-auto max-w-2xl rounded-xl border border-soft bg-surfaceStrong p-4 shadow-lg sm:inset-x-6 sm:bottom-6 sm:p-5"
    >
      <div className="flex items-start gap-3">
        <Cookie size={20} className="mt-0.5 shrink-0 text-primary" aria-hidden="true" />
        <div className="min-w-0">
          <p className="text-sm font-bold text-textDefault">We use a few cookies</p>
          <p className="mt-1 text-xs leading-relaxed text-text2 sm:text-sm">
            Only to keep you signed in, remember your theme, and — if you accept — to see which
            pages are visited. No advertising cookies. Read the{" "}
            <Link href="/cookies" className="font-semibold text-primary underline underline-offset-2">
              Cookie Policy
            </Link>
            .
          </p>
        </div>
      </div>
      <div className="mt-4 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => choose("accepted")}
          className="rounded-lg bg-primary px-4 py-2 text-sm font-bold text-white transition-colors hover:brightness-110"
        >
          Accept
        </button>
        <button
          type="button"
          onClick={() => choose("declined")}
          className="rounded-lg border border-soft bg-bg px-4 py-2 text-sm font-semibold text-textDefault transition-colors hover:border-primary hover:text-primary"
        >
          Decline
        </button>
      </div>
    </div>
  );
}
