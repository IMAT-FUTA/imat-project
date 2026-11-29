import type { Metadata } from "next";
import { LegalPage } from "@/components/legal/LegalPage";
import { buildPageMetadata } from "@/lib/seo";
import CookieSettingsButton from "./CookieSettingsButton";

export const metadata: Metadata = buildPageMetadata({
  title: "Cookie Policy · IMAT FUTA",
  description: "What cookies and local storage IMAT FUTA uses, and why.",
  path: "/cookies",
});

export default function CookiesPage() {
  return (
    <LegalPage
      title="Cookie Policy"
      lastUpdated="28 November 2026"
      intro="This site uses a small number of cookies and browser storage entries, only to keep you signed in and remember your preferences."
      sections={[{ id: "sign-in-session", label: "Sign-in session" }, { id: "preferences", label: "Preferences" }, { id: "what-we-remember", label: "What the site remembers" }, { id: "analytics", label: "Analytics" }, { id: "third-parties", label: "Third parties" }, { id: "your-control", label: "Your control" }]}
    >
      <section>
        <h2 id="sign-in-session" className="scroll-mt-28">Sign-in session</h2>
        <p>
          When members sign in, a session cookie is stored so the member portal recognises them while they
          browse. Signing out clears it. Without it, the portal cannot keep you signed in.
        </p>
      </section>
      <section>
        <h2 id="preferences" className="scroll-mt-28">Preferences</h2>
        <p>
          Your light/dark theme choice is saved in your browser&apos;s local storage so the site looks the
          same on your next visit. Clearing your browser data resets it to the default theme.
        </p>
      </section>
      <section>
        <h2 id="what-we-remember" className="scroll-mt-28">What the site remembers</h2>
        <p>
          Beyond cookies, the site keeps a few small notes in your browser&apos;s local storage so it can
          remember you between visits. None of them are sent to anyone, and clearing your browser data
          removes them all:
        </p>
        <ul className="mt-3 list-disc space-y-1.5 pl-5">
          <li><strong className="text-textDefault">Theme</strong> — your light/dark choice.</li>
          <li><strong className="text-textDefault">Cookie consent</strong> — whether you accepted or declined analytics.</li>
          <li><strong className="text-textDefault">Apply and report drafts</strong> — your unfinished application or report, so you can come back to it.</li>
          <li><strong className="text-textDefault">Last visit</strong> — when you last looked, so the dashboard and newsroom can show what is new since then.</li>
          <li><strong className="text-textDefault">Your tracked report</strong> — the tracking ID of the report you submitted, so the site can tell you when its status changes.</li>
          <li><strong className="text-textDefault">Directions choice</strong> — the directions service and travel mode you picked last time.</li>
          <li><strong className="text-textDefault">Seen news</strong> — which broadcasts you have already read.</li>
          <li><strong className="text-textDefault">Recent searches</strong> — your last few site searches, for quick repeat searches.</li>
          <li><strong className="text-textDefault">Evidence filter</strong> — the category you last browsed on the Evidence Board.</li>
          <li><strong className="text-textDefault">Contact draft</strong> — an unfinished message to the team.</li>
        </ul>
      </section>
      <section>
        <h2 id="analytics" className="scroll-mt-28">Analytics</h2>
        <p>
          We use Vercel Analytics to see which pages are visited and whether the site is performing
          well. These do not identify you personally and are not used for advertising.
        </p>
      </section>
      <section>
        <h2 id="third-parties" className="scroll-mt-28">Third parties</h2>
        <p>
          Embedded services on the site — Cloudflare Turnstile (the spam check on public forms) and
          Cloudinary (the photo uploader) — may set their own cookies under their own policies. We do not run advertising cookies.
        </p>
      </section>
      <section>
        <h2 id="your-control" className="scroll-mt-28">Your control</h2>
        <p>
          You can block or delete cookies in your browser settings. Blocking the session cookie will sign you
          out of the member portal and prevent signing in again until cookies are allowed. You can also change
          your analytics choice any time from the &quot;Cookie settings&quot; link in the site footer — it
          re-opens the consent banner. Declining means analytics is not loaded for you; the sign-in session
          and the Turnstile spam check still work, because they are needed for the site to function.
        </p>
        <CookieSettingsButton />
      </section>
    </LegalPage>
  );
}
