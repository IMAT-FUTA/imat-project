import type { Metadata } from "next";
import { LegalPage } from "@/components/legal/LegalPage";
import { buildPageMetadata } from "@/lib/seo";

export const metadata: Metadata = buildPageMetadata({
  title: "Privacy Policy · IMAT FUTA",
  description: "How IMAT FUTA collects, uses and protects your information.",
  path: "/privacy",
});

export default function PrivacyPage() {
  return (
    <LegalPage
      title="Privacy Policy"
      lastUpdated="29 November 2026"
      intro="The Infrastructure Maintenance Awareness Team (IMAT), FUTA, collects only the information it needs to run membership and campus infrastructure reporting."
      sections={[{ id: "what-we-collect", label: "What we collect" }, { id: "how-we-use-it", label: "How we use it" }, { id: "public-visibility", label: "Public visibility" }, { id: "ndpa-rights", label: "Your rights under the NDPA" }, { id: "retention", label: "How long we keep data" }, { id: "who-handles-data", label: "Who handles your data" }, { id: "your-choices", label: "Your choices" }]}
    >
      <section>
        <h2 id="what-we-collect" className="scroll-mt-28">What we collect</h2>
        <p>
          Membership applications (name, matric number, level, email, phone and your stated preferences),
          defect reports (description, category, severity, location and photos you choose to upload),
          contact messages, and volunteer hours you log. Member accounts also store your role and profile details.
        </p>
      </section>
      <section>
        <h2 id="how-we-use-it" className="scroll-mt-28">How we use it</h2>
        <p>
          Applications are reviewed by the IMAT recruitment board. Defect reports are routed to the technical
          team and, where needed, the Works &amp; Physical Planning Department. Contact messages are answered by
          the team. We do not sell, rent or share your personal information with advertisers or third parties.
        </p>
      </section>
      <section>
        <h2 id="public-visibility" className="scroll-mt-28">Public visibility</h2>
        <p>
          Public defect reports show the issue details you submitted. Internal severity metrics, officer
          assignments and your contact details are never shown publicly.
        </p>
      </section>
      <section>
        <h2 id="ndpa-rights" className="scroll-mt-28">Your rights under the NDPA</h2>
        <p>
          Under the Nigeria Data Protection Act 2023, you can ask to see the personal data we hold about you,
          ask us to correct it if it is wrong, and ask us to delete it. To make any of these requests, use the
          &quot;Request data deletion&quot; action on your{" "}
          <a href="/dashboard/profile" className="font-semibold text-primary underline underline-offset-2">profile page</a>{" "}
          (members), or reach the team through the{" "}
          <a href="/about" className="font-semibold text-primary underline underline-offset-2">contact form on the About page</a>.
          The team handles each request by hand and will confirm once it is done.
        </p>
      </section>
      <section>
        <h2 id="retention" className="scroll-mt-28">How long we keep data</h2>
        <p>
          We keep personal data only while it is needed for the purpose it was collected: membership records
          while you are a member, applications for the intake cycle they belong to, and contact messages until
          they are answered. Defect reports themselves stay on the public record as part of the campus
          history, but your name and contact details are removed from them when you ask for deletion.
        </p>
      </section>
      <section>
        <h2 id="who-handles-data" className="scroll-mt-28">Who handles your data</h2>
        <p>
          Your data is processed only by the services the site runs on: Supabase (database and sign-in),
          Resend (email), Vercel (hosting and analytics), and Cloudinary (photo uploads). They handle data
          only to provide those services, under their own privacy policies.
        </p>
      </section>
      <section>
        <h2 id="your-choices" className="scroll-mt-28">Your choices</h2>
        <p>
          You can ask for your personal information to be corrected or removed by contacting the team through
          the <a href="/about" className="font-semibold text-primary underline underline-offset-2">contact form on the About page</a>. Removing a member account also removes that member&apos;s access
          to the member portal.
        </p>
      </section>
    </LegalPage>
  );
}
