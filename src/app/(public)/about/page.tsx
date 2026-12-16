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
import { SAMPLE_CONTENT_ANCHOR } from "@/components/marketplace/sample-copy";
import { Container } from "@/components/shared/container";
import { PageHeader } from "@/components/shared/page-header";
import { Section } from "@/components/shared/section";
import { isPaymentsConfigured } from "@/lib/env";
import { buildMetadata } from "@/lib/seo";
import { cn } from "@/lib/utils";
import { getPublicViewer, getSampleDisclosure, getSiteFacts, loadSafely, type SampleShare } from "@/server/services/public";

export const metadata: Metadata = buildMetadata({
  title: "About",
  description:
    "What FORGE is, who it is for, how the marketplace works and what members pay for.",
  path: "/about",
});

/**
 * What the sample-content section says (§17). It renders only while the
 * sample disclosures are on (`getSampleDisclosure`), and its opening follows
 * the data: "Most" while samples outnumber genuine listings, "Some" once
 * genuine ones lead.
 */
function SampleContentText({ share }: { share: SampleShare }) {
  return (
    <>
      <p>
        FORGE is new. <strong>{share === "most" ? "Most" : "Some"} of the profiles, jobs and activity on FORGE are samples</strong>{" "}
        that FORGE generated to show how the marketplace works. Each sample is marked &ldquo;Sample&rdquo;.
      </p>
      <ul>
        <li>Members can browse samples, but they can&rsquo;t apply to, hire, message, invite, save, review or pay them.</li>
        <li>Sample ratings, reviews and completed work aren&rsquo;t anyone&rsquo;s track record or earnings.</li>
        <li>
          Sample profiles and companies aren&rsquo;t real people or businesses. They hold no one&rsquo;s personal data, and sample
          accounts use email addresses that can&rsquo;t receive mail.
        </li>
        <li>Genuine listings are shown first, and samples are retired as genuine activity grows.</li>
      </ul>
    </>
  );
}

/**
 * About (public, F1): what FORGE is and who it serves, how it works, what
 * members pay for, what FORGE does to keep things clear, how sample content
 * appears (`#sample-content`, linked from the site notice and from the terms
 * and privacy pages, §17) and the business details from the settings (§28).
 * No invented facts.
 */
export default async function AboutPage() {
  const [viewer, facts, sample] = await Promise.all([
    getPublicViewer(),
    loadSafely("about.site_facts", getSiteFacts),
    loadSafely("about.sample_disclosure", getSampleDisclosure),
  ]);
  const share = sample.ok ? sample.data : null;
  const checkoutOpen = isPaymentsConfigured();

  return (
    <>
      <Container size="lg" className="py-8 md:py-12">
        <PageHeader size="marketing" title="About FORGE" description={VALUE_PROPOSITION} />
        <div className="space-y-12">
          <Section size="marketing" title="What FORGE is">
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

          <Section size="marketing" title="How it works">
            <HowItWorks />
          </Section>

          <Section size="marketing" title="What members pay for" description="One membership, paid monthly or yearly, prepaid and never charged automatically.">
            {facts.ok ? <MembershipSummary pricing={facts.data.pricing} /> : <SectionUnavailable retryHref="/about" />}
          </Section>

          <Section size="marketing" title="What you can rely on">
            <TrustPoints
              milestonePaymentsMode={facts.ok ? facts.data.milestonePaymentsMode : null}
              samples={share !== null}
              checkoutOpen={checkoutOpen}
            />
          </Section>

          {share ? (
            <Section id={SAMPLE_CONTENT_ANCHOR} size="marketing" title="Sample profiles and jobs" className="scroll-mt-24">
              <div className={cn("rounded-xl border bg-card p-5 shadow-2xs sm:p-6", PROSE_CLASS)}>
                <SampleContentText share={share} />
              </div>
            </Section>
          ) : null}

          <Section size="marketing" title="Business details">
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
        links={startLinksFor(viewer, { checkoutOpen })}
      />
    </>
  );
}
