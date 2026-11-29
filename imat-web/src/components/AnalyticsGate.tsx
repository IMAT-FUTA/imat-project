"use client";

import { useEffect, useState } from "react";
import { Analytics } from "@vercel/analytics/next";
import { SpeedInsights } from "@vercel/speed-insights/next";
import { COOKIE_CONSENT_KEY } from "@/components/CookieConsent";

/** Loads Vercel Analytics + Speed Insights only after the visitor accepts
 * cookies (see CookieConsent). The Turnstile spam check is a security
 * control, not analytics, so it is not gated by this component. */
export default function AnalyticsGate() {
  const [consented, setConsented] = useState(false);

  useEffect(() => {
    const read = () => {
      try {
        setConsented(window.localStorage.getItem(COOKIE_CONSENT_KEY) === "accepted");
      } catch {
        setConsented(false);
      }
    };
    read();
    window.addEventListener("imat:cookie-consent-changed", read);
    window.addEventListener("storage", read);
    return () => {
      window.removeEventListener("imat:cookie-consent-changed", read);
      window.removeEventListener("storage", read);
    };
  }, []);

  if (!consented) return null;

  return (
    <>
      <Analytics />
      <SpeedInsights />
    </>
  );
}
