"use client";

/** Re-opens the cookie consent banner, the same as the "Cookie settings"
 * link in the footer — for visitors who are already reading the policy
 * and want to change their choice without scrolling to the footer. */
export default function CookieSettingsButton() {
  return (
    <button
      type="button"
      onClick={() => window.dispatchEvent(new Event("imat:open-cookie-settings"))}
      className="mt-4 inline-block rounded-lg bg-primary px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:brightness-110"
    >
      Open cookie settings
    </button>
  );
}
