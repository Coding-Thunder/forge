import type { Metadata } from "next";
import Link from "next/link";
import { ClosingCta } from "@/components/marketing/closing-cta";
import { CompanyDetailsList, hasCompanyDetails } from "@/components/marketing/company-details";
import { startLinksFor } from "@/components/marketing/ctas";
import { VALUE_PROPOSITION } from "@/components/marketing/hero";
import { HowItWorks } from "@/components/marketing/how-it-works";
import { PROSE_CLASS } from "@/components/marketing/legal-document";
import { MembershipSummary } from "@/components/marketing/membership-summary";
import { SectionUnavailable } from "@/components/marketing/section-unavailable";
import { TrustPoints } from "@/components/marketing/trust-points";
import { Container } from "@/components/shared/container";
import { PageHeader } from "@/components/shared/page-header";
import { Section } from "@/components/shared/section";
import { isPaymentsConfigured } from "@/lib/env";
import { buildMetadata } from "@/lib/seo";
import { cn } from "@/lib/utils";
import { getPublicViewer, getSiteFacts, loadSafely } from "@/server/services/public";

export const metadata: Metadata = buildMetadata({
  title: "About",
  description:
    "What FORGE is, who it is for, how the marketplace works, what members pay for, and how sample data appears while the marketplace grows.",
  path: "/about",
});

/** What the demo-data section says, by whether demo mode is on (§17). */
function DemoDataText({ demoMode }: { demoMode: boolean | null }) {
  return (
    <>
      {demoMode === true ? (
        <p>
          <strong>FORGE is currently showing a simulated marketplace.</strong> Alongside real accounts, the marketplace shows sample
          profiles, jobs and activity that show how the platform works. A notice at the top of each page says so while this is the
          case; you can hide it until you close your browser.
        </p>
      ) : demoMode === false ? (
        <p>
          <strong>The marketplace shows real accounts only.</strong> Sample data is switched off, so every job and profile in
          listings and search belongs to a real account.
        </p>
      ) : null}
      <ul>
        <li>
          Sample profiles, jobs, proposals, contracts and reviews are generated. They do not describe real people or businesses:
          sample profiles use generated names and initials instead of photos, and their email addresses cannot receive mail.
        </li>
        <li>
          You can browse sample listings and profiles, but you cannot apply to them, hire, message or pay them. Where you could
          otherwise be misled, they are labelled: reviews from sample contracts say &ldquo;Sample review&rdquo; and amounts from
          sample contracts say &ldquo;Simulated&rdquo;.
        </li>
        <li>
          Sample data is never counted in the figures FORGE shows to visitors, and it is never presented as a testimonial, as
          earnings or as hiring activity.
        </li>
        <li>
          Sample accounts can never pay or receive real money. A membership is for working with real accounts.
        </li>
        <li>When sample data is switched off, listings and search show real accounts only.</li>
      </ul>
    </>
  );
}

/**
 * About (public, F1): what FORGE is and who it serves, how it works, what
 * members pay for, what FORGE does to keep things clear, how sample data
 * appears (`#demo-data`, linked from the demo banner, §17) and the business
 * details from the settings (§28). No invented facts.
 */
export default async function AboutPage() {
  const [viewer, facts] = await Promise.all([getPublicViewer(), loadSafely("about.site_facts", getSiteFacts)]);

  return (
    <>
      <Container size="lg" className="py-8 md:py-12">
        <PageHeader title="About FORGE" description={VALUE_PROPOSITION} />
        <div className="space-y-12">
          <Section title="What FORGE is">
            <div className={PROSE_CLASS}>
              <p>
                FORGE is an online marketplace for freelance work. <strong>Clients</strong>, from individuals to businesses, post jobs
                and hire independent professionals. <strong>Freelancers</strong> build a profile, send proposals and deliver the work.
              </p>
              <p>
                Everything about a piece of work stays in one place: the job post, the proposals, the messages, the contract with its
                milestones, the files that were delivered and the reviews at the end. FORGE&rsquo;s staff run the marketplace: they
                moderate jobs and reports, help with disputes and answer support questions.
              </p>
              <p>
                Clients and freelancers use the marketplace with a paid FORGE membership, monthly or annual. There is no free tier, no
                paid badge and no paid boost in search, so every member works on the same terms.
              </p>
            </div>
          </Section>

          <Section title="How it works">
            <HowItWorks />
          </Section>

          <Section title="What members pay for" description="One membership, paid monthly or yearly, prepaid and never charged automatically.">
            {facts.ok ? <MembershipSummary pricing={facts.data.pricing} /> : <SectionUnavailable retryHref="/about" />}
          </Section>

          <Section title="What you can rely on">
            <TrustPoints milestonePaymentsMode={facts.ok ? facts.data.milestonePaymentsMode : null} />
          </Section>

          <Section id="demo-data" title="Sample data in the marketplace" className="scroll-mt-24">
            <div className={cn("rounded-xl border bg-card p-5 shadow-2xs sm:p-6", PROSE_CLASS)}>
              <DemoDataText demoMode={facts.ok ? facts.data.demoMode : null} />
            </div>
          </Section>

          <Section title="Business details">
            <div className="space-y-4">
              {facts.ok && hasCompanyDetails(facts.data.company) ? <CompanyDetailsList details={facts.data.company} /> : null}
              <p className="text-muted-foreground">
                Questions, partnership ideas or press enquiries are welcome on the{" "}
                <Link href="/contact" className="font-medium text-foreground underline underline-offset-2">
                  contact page
                </Link>
                .
              </p>
            </div>
          </Section>
        </div>
      </Container>
      <ClosingCta
        title="Work on FORGE"
        description="Create an account, choose whether you hire or work, and set up your profile."
        links={startLinksFor(viewer, { checkoutOpen: isPaymentsConfigured() })}
      />
    </>
  );
}
