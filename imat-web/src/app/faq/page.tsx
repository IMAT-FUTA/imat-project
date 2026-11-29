import type { Metadata } from "next";
import { LegalPage } from "@/components/legal/LegalPage";
import { buildPageMetadata } from "@/lib/seo";
import FaqContent from "./FaqContent";
import { FAQ_ENTRIES } from "./questions";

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
      sections={FAQ_ENTRIES.map((entry) => ({ id: entry.id, label: entry.question }))}
    >
      <FaqContent />
    </LegalPage>
  );
}
