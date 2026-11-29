import type { Metadata } from "next";
import { LegalPage } from "@/components/legal/LegalPage";
import { buildPageMetadata } from "@/lib/seo";

export const metadata: Metadata = buildPageMetadata({
  title: "Terms of Use · IMAT FUTA",
  description: "The terms for using the IMAT FUTA website and member portal.",
  path: "/terms",
});

export default function TermsPage() {
  return (
    <LegalPage
      title="Terms of Use"
      lastUpdated="29 November 2026"
      intro="By using the IMAT FUTA website you agree to these terms. They exist to keep campus reporting honest and the platform safe for everyone."
      sections={[{ id: "who-we-are", label: "Who we are" }, { id: "accurate-reports", label: "Accurate reports" }, { id: "acceptable-use", label: "Acceptable use" }, { id: "membership", label: "Membership" }, { id: "content", label: "Content" }, { id: "availability", label: "Availability" }, { id: "liability", label: "Liability" }, { id: "governing-law", label: "Governing law" }, { id: "changes", label: "Changes to these terms" }, { id: "complaints", label: "Complaints" }]}
    >
      <section>
        <h2 id="who-we-are" className="scroll-mt-28">Who we are</h2>
        <p>
          IMAT — the Infrastructure Maintenance Awareness Team — is a student-led initiative run by
          students of the Civil Engineering Department at the Federal University of Technology, Akure
          (FUTA). It is not an official body of the university, and FUTA is not responsible for this
          website, its content, or any action taken on the basis of what is published here.
        </p>
      </section>
      <section>
        <h2 id="accurate-reports" className="scroll-mt-28">Accurate reports</h2>
        <p>
          Submit defect reports that are truthful and based on what you observed on campus. False, misleading
          or duplicate reports may be removed, and accounts used to submit them may lose access.
        </p>
      </section>
      <section>
        <h2 id="acceptable-use" className="scroll-mt-28">Acceptable use</h2>
        <p>
          Do not use the site to spam, harass, impersonate another person, or upload content you do not have
          the right to share. Automated scraping or attempts to bypass the site&apos;s security checks are not allowed.
        </p>
      </section>
      <section>
        <h2 id="membership" className="scroll-mt-28">Membership</h2>
        <p>
          Membership is by application and approval by the IMAT board. Membership, roles and access to the
          member portal may be changed or removed by the team in line with the team&apos;s internal rules.
        </p>
      </section>
      <section>
        <h2 id="content" className="scroll-mt-28">Content</h2>
        <p>
          Reports, photos and other material you submit may be used by IMAT for infrastructure advocacy,
          reporting to the university, and public awareness, without identifying you personally.
        </p>
      </section>
      <section>
        <h2 id="availability" className="scroll-mt-28">Availability</h2>
        <p>
          The site is provided as-is for the benefit of the FUTA community. IMAT may change, suspend or
          discontinue any part of it at any time.
        </p>
      </section>
      <section>
        <h2 id="liability" className="scroll-mt-28">Liability</h2>
        <p>
          We work to keep reports and records accurate, but we cannot guarantee that every report is correct
          or that a reported defect will be fixed — fixing campus infrastructure is the university&apos;s
          responsibility, not ours. To the extent allowed by law, IMAT is not liable for any loss or damage
          arising from your use of the site or from acting on anything published on it.
        </p>
      </section>
      <section>
        <h2 id="governing-law" className="scroll-mt-28">Governing law</h2>
        <p>
          These terms are governed by the laws of the Federal Republic of Nigeria. Any dispute about them
          is resolved under Nigerian law.
        </p>
      </section>
      <section>
        <h2 id="changes" className="scroll-mt-28">Changes to these terms</h2>
        <p>
          We may update these terms when the site changes. The &quot;Last updated&quot; date at the bottom of
          this page will change with each update, and continued use of the site after an update means you
          accept the new terms.
        </p>
      </section>
      <section>
        <h2 id="complaints" className="scroll-mt-28">Complaints</h2>
        <p>
          If something on the site concerns you — a report you believe is wrong, content that should not be
          there, or the way your data was handled — reach the team through the{" "}
          <a href="/about" className="font-semibold text-primary underline underline-offset-2">contact form on the About page</a>.
          Tell us what happened and when, and the team will look into it.
        </p>
      </section>
    </LegalPage>
  );
}
