import type { ReactNode } from "react";
import Link from "next/link";

export type FaqEntry = {
  id: string;
  question: string;
  answer: ReactNode;
};

const linkClass = "font-semibold text-primary underline underline-offset-2";

export const FAQ_ENTRIES: FaqEntry[] = [
  {
    id: "what-is-imat",
    question: "What is IMAT?",
    answer: (
      <>
        The Infrastructure Maintenance Awareness Team is a student-led group in the Civil Engineering
        Department at the Federal University of Technology, Akure. Students report campus defects —
        broken walkways, bad roads, blocked drains, faulty streetlights — and the team verifies them,
        routes them to the right people, and publishes before-and-after evidence when they are fixed.
        IMAT is not an official body of the university.
      </>
    ),
  },
  {
    id: "how-to-report",
    question: "How do I report a defect?",
    answer: (
      <>
        Open <Link href="/report" className={linkClass}>Report an issue</Link> — no sign-in
        needed. Describe what you saw, pick the category and severity, add a photo if you can, and let
        the form capture your location. You will get a tracking ID to follow the report.
      </>
    ),
  },
  {
    id: "how-to-track",
    question: "How do I track my report?",
    answer: (
      <>
        On the <Link href="/issues" className={linkClass}>public issue tracker</Link>, use
        &quot;Track your report&quot; and enter your tracking ID — no sign-in needed. You can also
        browse every public issue and open one to see its status history and repair evidence.
      </>
    ),
  },
  {
    id: "defects-on-map",
    question: "Where can I see defects on a map?",
    answer: (
      <>
        The <Link href="/map" className={linkClass}>campus map</Link> pins reported defects on
        the FUTA campus, coloured by status. Tap a pin for the issue and a link to its full record.
        Pins show an approximate zone location until a real GPS location is captured for that defect.
      </>
    ),
  },
  {
    id: "how-to-join",
    question: "How do I join IMAT?",
    answer: (
      <>
        Fill in the <Link href="/apply" className={linkClass}>application form</Link>: your
        details, your level, up to two working groups, and the position you are interested in. The
        owner or an admin reviews applications; there is no public sign-up.
      </>
    ),
  },
  {
    id: "after-applying",
    question: "What happens after I apply?",
    answer: (
      <>
        Your application is reviewed and you will be accepted, waitlisted or rejected. If you are
        accepted, you get an email naming the role you were given — it may not be one of the positions
        you picked. You confirm by setting your password from the email link (the link lasts 24 hours)
        and logging in; you only count as an active member once you have done that.
      </>
    ),
  },
  {
    id: "who-sees-my-info",
    question: "Who can see my information?",
    answer: (
      <>
        Public reports show only the issue details you submitted. Your name, email and phone are never
        shown publicly. The public members page shows a member&apos;s name and role only. Your
        application details are visible only to the people who review applications.
      </>
    ),
  },
  {
    id: "news-alerts",
    question: "How do I turn on news alerts?",
    answer: (
      <>
        On the <Link href="/newsroom" className={linkClass}>Newsroom page</Link>, tap
        &quot;Enable news alerts&quot;. Signed-in members get email and in-app alerts as well. For
        browser pop-up notifications, open the site in your phone&apos;s Chrome app — the in-app browser
        cannot receive them.
      </>
    ),
  },
  {
    id: "mistake-in-report",
    question: "I found a mistake in a report — what do I do?",
    answer: (
      <>
        Members can add a comment on the defect from the dashboard defect page, and the team reads it.
        Anyone else can use the contact form on the{" "}
        <Link href="/about" className={linkClass}>About page</Link> and quote the defect&apos;s
        tracking ID.
      </>
    ),
  },
  {
    id: "contact-team",
    question: "How do I contact the team?",
    answer: (
      <>
        Use the contact form on the{" "}
        <Link href="/about" className={linkClass}>About page</Link>. The team answers messages
        there, and members can also reach the team from the member portal.
      </>
    ),
  },
];
