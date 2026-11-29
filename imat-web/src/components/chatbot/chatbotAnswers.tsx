import type { ReactNode } from "react";
import Link from "next/link";
import { FAQ_ENTRIES } from "@/app/faq/questions";

const linkClass = "font-semibold text-primary underline underline-offset-2";

function faqAnswer(id: string): ReactNode {
  return FAQ_ENTRIES.find((entry) => entry.id === id)?.answer ?? null;
}

export type ChatRule = {
  id: string;
  /** Lowercase keywords; single words match whole words, phrases match as-is. */
  keywords: string[];
  answer: ReactNode;
};

/**
 * Rule-based answers ONLY from the site's own content — the FAQ page, the
 * About page and the public pages themselves. Nothing here is invented and
 * there is no LLM and no network call: the matcher below just scores keyword
 * hits over this list. When nothing matches, the caller falls back to
 * CHAT_FALLBACK_ANSWER, which says so plainly and points at the FAQ and the
 * contact form instead of guessing.
 */
export const CHAT_RULES: ChatRule[] = [
  {
    id: "what-is-imat",
    keywords: [
      "what is imat",
      "about imat",
      "what does imat do",
      "who is imat",
      "tell me about imat",
      "imat meaning",
      "what is the imat",
      "what is this site",
      "what is this website",
    ],
    answer: faqAnswer("what-is-imat"),
  },
  {
    id: "how-to-report",
    keywords: [
      "report",
      "report a defect",
      "report an issue",
      "how to report",
      "broken",
      "pothole",
      "leak",
      "leaking",
      "damage",
      "damaged",
      "complain",
      "complaint",
      "cracked",
      "blocked drain",
      "streetlight",
      "street light",
    ],
    answer: faqAnswer("how-to-report"),
  },
  {
    id: "how-to-track",
    keywords: [
      "track",
      "tracking",
      "track my report",
      "status of my report",
      "where is my report",
      "follow my report",
      "follow up",
      "check my report",
      "tracking id",
    ],
    answer: faqAnswer("how-to-track"),
  },
  {
    id: "defects-on-map",
    keywords: ["map", "campus map", "location", "pin", "pins", "find a defect"],
    answer: faqAnswer("defects-on-map"),
  },
  {
    id: "how-to-join",
    keywords: [
      "join",
      "join imat",
      "apply",
      "application",
      "how to join",
      "become a member",
      "membership",
      "sign up",
      "register",
    ],
    answer: faqAnswer("how-to-join"),
  },
  {
    id: "after-applying",
    keywords: [
      "after i apply",
      "after applying",
      "application status",
      "status of my application",
      "my application status",
      "check my application",
      "accepted",
      "waitlisted",
      "rejected",
      "am i accepted",
      "my application",
    ],
    answer: faqAnswer("after-applying"),
  },
  {
    id: "eligibility",
    keywords: [
      "eligibility",
      "eligible",
      "requirements",
      "who can join",
      "can join",
      "cgpa",
      "200l",
      "300l",
      "400l",
      "500l",
      "civil engineering only",
      "minimum cgpa",
    ],
    answer: (
      <>
        Membership is for Civil Engineering students, 200L–500L, with a CGPA of at least 3.00, and at
        most 25 members per intake cycle. If that is you, fill in the{" "}
        <Link href="/apply" className={linkClass}>
          application form
        </Link>
        .
      </>
    ),
  },
  {
    id: "who-sees-my-info",
    keywords: ["privacy", "my information", "my details", "personal information", "who can see", "who sees my"],
    answer: faqAnswer("who-sees-my-info"),
  },
  {
    id: "news-alerts",
    keywords: ["news alert", "news alerts", "alert", "alerts", "notification", "notifications", "subscribe", "notify me"],
    answer: faqAnswer("news-alerts"),
  },
  {
    id: "mistake-in-report",
    keywords: ["mistake", "mistake in a report", "mistake in my report", "found a mistake", "report a mistake", "wrong information", "correction", "correct a report", "error in a report", "wrong in a report"],
    answer: faqAnswer("mistake-in-report"),
  },
  {
    id: "contact-team",
    keywords: [
      "contact",
      "contact the team",
      "talk to",
      "reach the team",
      "email the team",
      "message the team",
      "get in touch",
    ],
    answer: faqAnswer("contact-team"),
  },
  {
    id: "evidence",
    keywords: ["evidence", "proof", "before and after", "repair photo", "fixed photo", "photos of repairs", "has it been fixed"],
    answer: (
      <>
        The <Link href="/evidence" className={linkClass}>Evidence Board</Link> shows before-and-after
        photos of fixed defects. Evidence is only published once the defect it belongs to is resolved.
      </>
    ),
  },
  {
    id: "newsroom",
    keywords: ["news", "newsroom", "announcement", "announcements", "broadcast", "updates", "latest news"],
    answer: (
      <>
        Campus news and broadcasts live on the{" "}
        <Link href="/newsroom" className={linkClass}>Newsroom</Link>. You can turn on news alerts
        from that page.
      </>
    ),
  },
  {
    id: "members",
    keywords: ["members", "member list", "who are the members", "team members", "officers", "executives"],
    answer: (
      <>
        The <Link href="/members" className={linkClass}>members page</Link> lists every active member
        by name and role — nothing else is shown publicly.
      </>
    ),
  },
  {
    id: "search",
    keywords: ["search", "find", "look for", "looking for"],
    answer: (
      <>
        Use the search icon in the top bar, or go straight to{" "}
        <Link href="/search" className={linkClass}>Search</Link> — it searches defects, news,
        evidence, members and places on campus.
      </>
    ),
  },
  {
    id: "portal-analytics",
    keywords: ["analytics", "statistics", "stats", "numbers", "how many defects", "portal", "dashboard numbers"],
    answer: (
      <>
        Public campus numbers live on the <Link href="/portal" className={linkClass}>Portal</Link> —
        the <Link href="/portal/analytics" className={linkClass}>analytics page</Link> shows totals,
        resolution times and breakdowns by zone and severity.
      </>
    ),
  },
  {
    id: "login",
    keywords: ["login", "log in", "sign in", "sign-in", "password", "forgot password", "can not log in", "cannot log in"],
    answer: (
      <>
        Members sign in at <Link href="/login" className={linkClass}>Login</Link>. Forgot your
        password? Use the “Forgot password” link there. There is no public sign-up — to join, apply
        at <Link href="/apply" className={linkClass}>Apply</Link>.
      </>
    ),
  },
  {
    id: "groups-positions",
    keywords: ["working group", "working groups", "position", "positions", "president", "role", "roles", "officer"],
    answer: (
      <>
        On the application form you pick up to two working groups and the position you are interested
        in — but the role you are given may be a different one. See{" "}
        <Link href="/apply" className={linkClass}>Apply</Link>.
      </>
    ),
  },
  {
    id: "status-meanings",
    keywords: [
      "status",
      "what does reported mean",
      "what does resolved mean",
      "under assessment",
      "escalated",
      "works notified",
      "what do the statuses mean",
    ],
    answer: (
      <>
        Defect statuses mean: <strong>Reported</strong> — the team has logged it;{" "}
        <strong>Under Assessment</strong> — it is being checked; <strong>Escalated</strong> — it
        needs urgent attention; <strong>Works Notified</strong> — the Works Department has been told;{" "}
        <strong>Resolved</strong> — it is fixed. You can follow any report from the{" "}
        <Link href="/issues" className={linkClass}>public issue tracker</Link>.
      </>
    ),
  },
  {
    id: "cost",
    keywords: ["cost", "fee", "pay", "payment", "price", "how much", "free"],
    answer: (
      <>
        Reporting a defect and applying to join are both free — the site never asks for payment.
      </>
    ),
  },
  {
    id: "where-is-imat",
    keywords: ["where are you", "where is the office", "where is imat located", "where is imat based"],
    answer: <>IMAT is based in the Civil Engineering Department at the Federal University of Technology, Akure.</>,
  },
];

export const CHAT_SUGGESTIONS: string[] = [
  "How do I report a defect?",
  "How do I track my report?",
  "How do I join IMAT?",
];

export const CHAT_GREETING_ANSWER: ReactNode = (
  <>
    Hello! I can help with anything on this site — reporting a defect, tracking a report, joining IMAT,
    or finding a page. What do you need?
  </>
);

export const CHAT_HELP_ANSWER: ReactNode = (
  <>
    You can ask me how to report a defect, track a report, join IMAT, find the campus map, or check an
    application. I only answer from what is on this site — if I do not know, I will point you to the
    right page instead of guessing.
  </>
);

export const CHAT_THANKS_ANSWER: ReactNode = <>You are welcome — anything else about the site, just ask.</>;

export const CHAT_FALLBACK_ANSWER: ReactNode = (
  <>
    I do not know that one — I only answer from what is on this site, so I will not guess. Try the{" "}
    <Link href="/faq" className={linkClass}>FAQ</Link>, or ask the team through the contact form on
    the <Link href="/about#contact" className={linkClass}>About page</Link>.
  </>
);

export function normalizeChatInput(input: string): string {
  return ` ${input.toLowerCase().replace(/[^a-z0-9]+/g, " ").replace(/\s+/g, " ").trim()} `;
}

function scoreRule(text: string, rule: ChatRule): number {
  let score = 0;
  for (const keyword of rule.keywords) {
    // Single words match whole words only; phrases match as-is.
    const hit = keyword.includes(" ") ? text.includes(keyword) : text.includes(` ${keyword} `);
    if (hit) score += 1;
  }
  return score;
}

/** Best-matching rule answer, or null when no rule matches. Ties go to the first rule. */
export function findChatAnswer(input: string): ReactNode | null {
  const text = normalizeChatInput(input);
  if (!text.trim()) return null;
  let best: ChatRule | null = null;
  let bestScore = 0;
  for (const rule of CHAT_RULES) {
    const score = scoreRule(text, rule);
    if (score > bestScore) {
      best = rule;
      bestScore = score;
    }
  }
  return best ? best.answer : null;
}

const GREETINGS = ["hi", "hello", "hey", "good morning", "good afternoon", "good evening"];

export function isChatGreeting(input: string): boolean {
  const text = normalizeChatInput(input).trim();
  return GREETINGS.some((greeting) => text === greeting || text.startsWith(`${greeting} `));
}

export function isChatHelp(input: string): boolean {
  const text = normalizeChatInput(input);
  return (
    text.includes(" help ") ||
    text.includes("what can you do") ||
    text.includes("what can i ask") ||
    text.includes("what do you do")
  );
}

export function isChatThanks(input: string): boolean {
  const text = normalizeChatInput(input);
  return text.includes(" thank ") || text.includes(" thanks ") || text.includes(" thx ");
}
