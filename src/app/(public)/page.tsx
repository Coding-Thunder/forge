import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRightIcon, BriefcaseBusinessIcon, LayersIcon, UsersRoundIcon } from "lucide-react";
import { CategoryGrid } from "@/components/marketing/category-tile";
import { ClosingCta } from "@/components/marketing/closing-cta";
import { HIRE_TALENT, JOIN_AS_FREELANCER, startLinksFor, type MarketingLink } from "@/components/marketing/ctas";
import { Hero, VALUE_PROPOSITION } from "@/components/marketing/hero";
import { HowItWorks } from "@/components/marketing/how-it-works";
import { MarketingSection } from "@/components/marketing/marketing-section";
import { MembershipSummary } from "@/components/marketing/membership-summary";
import { SectionUnavailable } from "@/components/marketing/section-unavailable";
import { TrustPoints } from "@/components/marketing/trust-points";
import { FreelancerCard } from "@/components/marketplace/freelancer-card";
import { JobCard } from "@/components/marketplace/job-card";
import { EmptyState } from "@/components/shared/empty-state";
import { Button } from "@/components/ui/button";
import { env, isPaymentsConfigured } from "@/lib/env";
import { formatMoney } from "@/lib/money";
import { buildMetadata, jsonLdScript, organizationJsonLd, SITE_NAME, SITE_TAGLINE, websiteJsonLd } from "@/lib/seo";
import { listFeaturedFreelancers } from "@/server/services/marketplace/freelancers";
import { listLatestJobs } from "@/server/services/marketplace/jobs";
import { getPublicViewer, getSampleDisclosure, getSiteFacts, listHomeCategories, loadSafely } from "@/server/services/public";

export const metadata: Metadata = buildMetadata({
  title: `${SITE_NAME} · ${SITE_TAGLINE}`,
  absoluteTitle: true,
  description: VALUE_PROPOSITION,
  path: "/",
});

const PREVIEW_JOBS = 6;
const PREVIEW_FREELANCERS = 3;

/** The preview's description, and its form while samples are on show (§17). */
const PREVIEW_DESCRIPTION = "A preview of what members see. Members can open every job and profile, search the marketplace and apply.";
const SAMPLE_PREVIEW_DESCRIPTION =
  "A preview of the marketplace. Sample jobs and profiles are marked “Sample”. Members can open every listing and apply to real jobs.";

function LinkButton({ link, variant = "outline" }: { link: MarketingLink; variant?: "default" | "outline" }) {
  return (
    <Button asChild variant={variant}>
      <Link href={link.href}>{link.label}</Link>
    </Button>
  );
}

/**
 * Home (F1): what FORGE is, a search into the marketplace, categories, a
 * preview of recent jobs and freelancers (illustrations of the product,
 * never statistics; each sample carries its "Sample" label, §17), how it
 * works, membership prices from the settings, what FORGE does to keep things
 * clear, and where to start.
 */
export default async function HomePage() {
  const viewer = await getPublicViewer();
  const [categories, jobs, freelancers, facts, sampleDisclosure] = await Promise.all([
    loadSafely("home.categories", () => listHomeCategories()),
    loadSafely("home.latest_jobs", () => listLatestJobs(viewer, PREVIEW_JOBS)),
    loadSafely("home.featured_freelancers", () => listFeaturedFreelancers(PREVIEW_FREELANCERS)),
    loadSafely("home.site_facts", getSiteFacts),
    loadSafely("home.sample_disclosure", getSampleDisclosure),
  ]);
  const samples = sampleDisclosure.ok && sampleDisclosure.data !== null;
  const siteUrl = env().APP_URL;
  const checkoutOpen = isPaymentsConfigured();
  const links = startLinksFor(viewer, { checkoutOpen });
  const company = facts.ok ? facts.data.company : null;
  const pricing = facts.ok ? facts.data.pricing : null;

  return (
    <>
      {jsonLdScript(
        organizationJsonLd({
          siteUrl,
          legalName: company?.legalName,
          email: company?.supportEmail,
          telephone: company?.supportPhone,
          address: company?.address,
        }),
        "organization",
      )}
      {jsonLdScript(websiteJsonLd({ siteUrl }), "website")}

      <Hero links={links} />

      <MarketingSection
        id="categories"
        eyebrow="Categories"
        title="Browse by category"
        description="Every job on FORGE belongs to a category. Pick one to see its open jobs."
        actions={
          <Button asChild variant="ghost">
            <Link href="/categories">
              See all categories
              <ArrowRightIcon data-icon="inline-end" aria-hidden />
            </Link>
          </Button>
        }
      >
        {!categories.ok ? (
          <SectionUnavailable retryHref="/" />
        ) : categories.data.length === 0 ? (
          <EmptyState
            icon={LayersIcon}
            title="Categories are being set up"
            description="Categories appear here once the marketplace team has added them. Questions in the meantime? Get in touch."
            action={
              <Button asChild variant="outline">
                <Link href="/contact">Contact us</Link>
              </Button>
            }
          />
        ) : (
          <CategoryGrid categories={categories.data} />
        )}
      </MarketingSection>

      <MarketingSection
        id="preview"
        tone="muted"
        eyebrow="Inside the marketplace"
        title="Recent jobs and freelancers"
        description={samples ? SAMPLE_PREVIEW_DESCRIPTION : PREVIEW_DESCRIPTION}
      >
        <div className="space-y-10">
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="type-title-3 text-foreground">Recent jobs</h3>
              <Button asChild variant="ghost" size="sm">
                <Link href="/jobs">
                  Browse jobs
                  <ArrowRightIcon data-icon="inline-end" aria-hidden />
                </Link>
              </Button>
            </div>
            {!jobs.ok ? (
              <SectionUnavailable retryHref="/" />
            ) : jobs.data.length === 0 ? (
              <EmptyState
                icon={BriefcaseBusinessIcon}
                title="No open jobs yet"
                description="New jobs appear here as soon as clients publish them."
                action={<LinkButton link={viewer ? (links[0] ?? HIRE_TALENT) : HIRE_TALENT} />}
              />
            ) : (
              <ul className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
                {jobs.data.map((job) => (
                  <li key={job.id}>
                    <JobCard job={job} className="h-full" />
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="type-title-3 text-foreground">Freelancers</h3>
              <Button asChild variant="ghost" size="sm">
                <Link href="/freelancers">
                  Browse freelancers
                  <ArrowRightIcon data-icon="inline-end" aria-hidden />
                </Link>
              </Button>
            </div>
            {!freelancers.ok ? (
              <SectionUnavailable retryHref="/" />
            ) : freelancers.data.length === 0 ? (
              <EmptyState
                icon={UsersRoundIcon}
                title="No freelancer profiles to show yet"
                description="Profiles appear here once freelancers finish setting up."
                action={<LinkButton link={viewer ? (links[0] ?? JOIN_AS_FREELANCER) : JOIN_AS_FREELANCER} />}
              />
            ) : (
              <ul className="grid gap-3 md:grid-cols-3">
                {freelancers.data.map((freelancer) => (
                  <li key={freelancer.id}>
                    <FreelancerCard freelancer={freelancer} className="h-full" />
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </MarketingSection>

      <MarketingSection
        id="how-it-works"
        eyebrow="How it works"
        title="From job post to approved milestone"
        description="Clients and freelancers follow the same path, in the same place: jobs, proposals, contracts, milestones and messages."
      >
        <HowItWorks />
      </MarketingSection>

      <MarketingSection
        id="membership"
        tone="muted"
        eyebrow="Membership"
        title="One membership for clients and freelancers"
        description="Using the marketplace takes a FORGE membership. There is no free tier and no paid boost: every member works on the same terms."
      >
        {pricing ? <MembershipSummary pricing={pricing} /> : <SectionUnavailable retryHref="/" />}
      </MarketingSection>

      <MarketingSection
        id="trust"
        eyebrow="Trust"
        title="What you can rely on"
        description="How FORGE handles accounts, support access and payments."
      >
        <TrustPoints
          milestonePaymentsMode={facts.ok ? facts.data.milestonePaymentsMode : null}
          samples={samples}
          checkoutOpen={checkoutOpen}
        />
      </MarketingSection>

      <ClosingCta
        title="Start on FORGE"
        description={
          pricing
            ? `Create an account, choose whether you hire or work, and set up your profile. Membership is ${formatMoney(pricing.monthly.price)} a month or ${formatMoney(pricing.annual.price)} a year.`
            : "Create an account, choose whether you hire or work, and set up your profile."
        }
        links={links}
      />
    </>
  );
}
