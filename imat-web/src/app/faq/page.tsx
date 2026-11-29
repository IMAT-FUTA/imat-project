import type { Metadata } from "next";
import Link from "next/link";
import { LegalPage } from "@/components/legal/LegalPage";
import { buildPageMetadata } from "@/lib/seo";

export const metadata: Metadata = buildPageMetadata({
  title: "Frequently Asked Questions · IMAT FUTA",
  description: "How to report a defect, track it, join IMAT, and get help on the IMAT FUTA website.",
  path: "/faq",
});

export default function FaqPage() {
  return (
    <LegalPage
      title="Frequently Asked Questions"
      lastUpdated="29 November 2026"
      intro="Short answers to the questions people ask most about reporting defects and joining IMAT."
    >
      <section>
        <h2>What is IMAT?</h2>
        <p>
          The Infrastructure Maintenance Awareness Team is a student-led group in the Civil Engineering
          Department at the Federal University of Technology, Akure. Students report campus defects —
          broken walkways, bad roads, blocked drains, faulty streetlights — and the team verifies them,
          routes them to the right people, and publishes before-and-after evidence when they are fixed.
          IMAT is not an official body of the university.
        </p>
      </section>
      <section>
        <h2>How do I report a defect?</h2>
        <p>
          Open <Link href="/report" className="font-semibold text-primary underline underline-offset-2">Report an issue</Link> —
          no sign-in needed. Describe what you saw, pick the category and severity, add a photo if you can,
          and let the form capture your location. You will get a tracking ID to follow the report.
        </p>
      </section>
      <section>
        <h2>How do I track my report?</h2>
        <p>
          On the <Link href="/issues" className="font-semibold text-primary underline underline-offset-2">public issue tracker</Link>,
          use &quot;Track your report&quot; and enter your tracking ID — no sign-in needed. You can also
          browse every public issue and open one to see its status history and repair evidence.
        </p>
      </section>
      <section>
        <h2>Where can I see defects on a map?</h2>
        <p>
          The <Link href="/map" className="font-semibold text-primary underline underline-offset-2">campus map</Link> pins
          reported defects on the FUTA campus, coloured by status. Tap a pin for the issue and a link to its
          full record. Pins show an approximate zone location until a real GPS location is captured for
          that defect.
        </p>
      </section>
      <section>
        <h2>How do I join IMAT?</h2>
        <p>
          Fill in the <Link href="/apply" className="font-semibold text-primary underline underline-offset-2">application form</Link>:
          your details, your level, up to two working groups, and the position you are interested in. The
          owner or an admin reviews applications; there is no public sign-up.
        </p>
      </section>
      <section>
        <h2>What happens after I apply?</h2>
        <p>
          Your application is reviewed and you will be accepted, waitlisted or rejected. If you are
          accepted, you get an email naming the role you were given — it may not be one of the positions
          you picked. You confirm by setting your password from the email link (the link lasts 24 hours)
          and logging in; you only count as an active member once you have done that.
        </p>
      </section>
      <section>
        <h2>Who can see my information?</h2>
        <p>
          Public reports show only the issue details you submitted. Your name, email and phone are never
          shown publicly. The public members page shows a member&apos;s name and role only. Your application
          details are visible only to the people who review applications.
        </p>
      </section>
      <section>
        <h2>How do I turn on news alerts?</h2>
        <p>
          On the <Link href="/newsroom" className="font-semibold text-primary underline underline-offset-2">Newsroom page</Link>,
          tap &quot;Enable news alerts&quot;. Signed-in members get email and in-app alerts as well. For
          browser pop-up notifications, open the site in your phone&apos;s Chrome app — the in-app browser
          cannot receive them.
        </p>
      </section>
      <section>
        <h2>I found a mistake in a report — what do I do?</h2>
        <p>
          Members can add a comment on the defect from the dashboard defect page, and the team reads it.
          Anyone else can use the contact form on the{" "}
          <Link href="/about" className="font-semibold text-primary underline underline-offset-2">About page</Link> and
          quote the defect&apos;s tracking ID.
        </p>
      </section>
      <section>
        <h2>How do I contact the team?</h2>
        <p>
          Use the contact form on the{" "}
          <Link href="/about" className="font-semibold text-primary underline underline-offset-2">About page</Link>.
          The team answers messages there, and members can also reach the team from the member portal.
        </p>
      </section>
    </LegalPage>
  );
}
