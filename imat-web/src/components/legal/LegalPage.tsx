import type { ReactNode } from "react";
import { Breadcrumbs } from "@/components/layout/Breadcrumbs";

type LegalPageProps = {
  title: string;
  intro: string;
  /** e.g. "28 November 2026" — the date this page was last changed. */
  lastUpdated: string;
  /** Sections on the page — rendered as an "On this page" jump list.
   * The section elements themselves must carry the matching ids. */
  sections?: { id: string; label: string }[];
  children: ReactNode;
};

/** Shared shell for the minimal static legal pages. `lastUpdated` is
 * per-page so editing one page does not stamp the others with its date. */
export function LegalPage({ title, intro, lastUpdated, sections, children }: LegalPageProps) {
  return (
    <div className="mx-auto min-h-screen max-w-3xl px-4 py-14 sm:px-6 md:py-20">
      <Breadcrumbs className="mb-8" />
      <h1 className="mb-3 text-3xl font-bold text-textDefault md:text-4xl">{title}</h1>
      <p className="mb-8 max-w-2xl text-text2">{intro}</p>
      {sections && sections.length > 0 && (
        <nav aria-label="On this page" className="mb-8 rounded-xl border border-borderDark bg-surface p-4">
          <p className="mb-2 text-xs font-mono uppercase tracking-[0.16em] text-text3">On this page</p>
          <ul className="space-y-1.5 text-sm">
            {sections.map((section) => (
              <li key={section.id}>
                <a
                  href={`#${section.id}`}
                  className="font-semibold text-primary underline-offset-2 hover:underline"
                >
                  {section.label}
                </a>
              </li>
            ))}
          </ul>
        </nav>
      )}
      <div className="space-y-6 text-sm leading-relaxed text-text2 [&_h2]:mb-2 [&_h2]:text-lg [&_h2]:font-bold [&_h2]:text-textDefault">
        {children}
      </div>
      <nav aria-label="Legal pages" className="mb-8 flex flex-wrap gap-2">
        {(
          [
            { href: "/faq", label: "FAQ" },
            { href: "/privacy", label: "Privacy" },
            { href: "/terms", label: "Terms" },
            { href: "/cookies", label: "Cookies" },
            { href: "/accessibility", label: "Accessibility" },
          ] as const
        ).map(({ href, label }) => (
          <a
            key={href}
            href={href}
            className="rounded-full border border-soft bg-bg px-3 py-1.5 text-xs font-semibold text-text2 transition-colors hover:border-primary hover:text-primary"
          >
            {label}
          </a>
        ))}
      </nav>
      <p className="mt-10 border-t border-soft pt-6 text-xs text-text3">
        Last updated: {lastUpdated}. Questions about this page? Reach the IMAT team through the{" "}
        <a href="/about" className="font-semibold text-primary underline underline-offset-2">
          contact form on the About page
        </a>
        .
      </p>
    </div>
  );
}
