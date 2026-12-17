import type { Metadata } from "next";
import Link from "next/link";
import { BadgeCheckIcon, InfoIcon } from "lucide-react";
import { PROCESSOR_NOTE, RENEWAL_TERMS } from "@/components/billing/copy";
import { FaqList, type FaqItem } from "@/components/marketing/faq-list";
import { PROSE_CLASS } from "@/components/marketing/legal-document";
import { MembershipUnlocks, PricingPlans } from "@/components/marketing/pricing-plans";
import { taxText } from "@/components/marketing/pricing-copy";
import { SectionUnavailable } from "@/components/marketing/section-unavailable";
import { sampleMarketplaceNotice, type SampleNotice } from "@/components/marketplace/sample-copy";
import { Container } from "@/components/shared/container";
import { PageHeader } from "@/components/shared/page-header";
import { Section } from "@/components/shared/section";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { formatMoney } from "@/lib/money";
import { buildMetadata } from "@/lib/seo";
import { cn } from "@/lib/utils";
import { RENEWAL_WINDOW_DAYS } from "@/server/services/billing/period";
import {
  getPricingOverview,
  getPublicViewer,
  getSampleDisclosure,
  loadSafely,
  pricingCtaFor,
  type PricingCta,
  type PricingOverviewDTO,
} from "@/server/services/public";
import { isPaymentsConfigured } from "@/lib/env";

export const metadata: Metadata = buildMetadata({
  title: "Pricing",
  description:
    "FORGE membership for clients and freelancers: pay monthly or yearly, prepaid, with no automatic charges. See the prices, what membership includes and how billing works.",
  path: "/pricing",
});

function faqItems(pricing: PricingOverviewDTO): FaqItem[] {
  return [
    {
      id: "why",
      question: "Why does FORGE need a membership?",
      answer: (
        <p>
          Membership is how FORGE pays for running the marketplace. Every client and freelancer who uses it is a member on the same
          terms: there is no free tier, no paid badge and no paid boost in search.
        </p>
      ),
    },
    {
      id: "browse",
      question: "Can I look around before I pay?",
      answer: (
        <p>
          Yes. The home page, categories, pricing and company pages are open to everyone, and you can create an account and set up
          your profile without paying. Opening jobs and freelancer profiles, applying, hiring and messaging are for members.
        </p>
      ),
    },
    {
      id: "ends",
      question: "When does my membership end?",
      answer: (
        <>
          <p>
            Each payment adds one period: 1 calendar month or 12 calendar months. You can renew in the last {RENEWAL_WINDOW_DAYS} days
            of a period; the new period then starts when the current one ends, so you never lose days.
          </p>
          <p>
            We remind you 3 days before your membership ends. Nothing is charged automatically: to continue, you renew yourself.
          </p>
        </>
      ),
    },
    {
      id: "cancel",
      question: "What happens if I cancel?",
      answer: (
        <p>
          Cancelling stops the renewal reminders. You keep access until the end of the period you have paid for, and you can resume
          before then from your billing page.
        </p>
      ),
    },
    {
      id: "after",
      question: "What happens when my membership ends?",
      answer: (
        <p>
          You can no longer post or apply to jobs, review proposals, hire, message or work on contracts until you renew. Open jobs
          stay listed and can still receive proposals, so pause or close any you no longer need before the end. Your profile and your
          history stay in your account, and renewing picks up where you left off.
        </p>
      ),
    },
    {
      id: "refunds",
      question: "Can I get a refund?",
      answer: (
        <p>
          Refunds are explained in the <Link href="/refund-policy">refund policy</Link>. A full refund removes the period that
          payment paid for; a partial refund leaves your membership as it is.
        </p>
      ),
    },
    {
      id: "intro",
      question: "How does the introductory price work?",
      answer: pricing.intro ? (
        <p>
          Your first {pricing.intro.periods === 1 ? "monthly payment costs" : `${pricing.intro.periods} monthly payments cost`}{" "}
          {formatMoney(pricing.intro.price)} each. After that, monthly membership costs {formatMoney(pricing.monthly.price)}. The
          annual plan always costs {formatMoney(pricing.annual.price)}.
        </p>
      ) : (
        <p>There is no introductory price at the moment. Monthly and annual prices are the same for everyone.</p>
      ),
    },
    {
      id: "tax",
      question: "Is tax included?",
      answer: <p>{taxText(pricing)}</p>,
    },
  ];
}

function ViewerCta({ cta }: { cta: PricingCta }) {
  if (cta.manage) {
    return (
      <Alert variant="success" role="status">
        <BadgeCheckIcon aria-hidden />
        <AlertTitle>{cta.note ?? "Your membership is active."}</AlertTitle>
        <AlertDescription>
          <Button asChild size="sm" variant="outline" className="mt-1">
            <Link href={cta.manage.href}>{cta.manage.label}</Link>
          </Button>
        </AlertDescription>
      </Alert>
    );
  }
  if (!cta.note) return null;
  return (
    <Alert variant="info" role="status">
      <InfoIcon aria-hidden />
      <AlertDescription>{cta.note}</AlertDescription>
    </Alert>
  );
}

/**
 * The prices and the sample note above them (`getSampleDisclosure`, §17).
 * They load together, so the prices never show without the note while it applies.
 */
async function loadPricing(): Promise<{ pricing: PricingOverviewDTO; sampleNotice: SampleNotice | null }> {
  const [pricing, sampleDisclosure] = await Promise.all([getPricingOverview(), getSampleDisclosure()]);
  return { pricing, sampleNotice: sampleDisclosure ? sampleMarketplaceNotice(sampleDisclosure) : null };
}

/**
 * Pricing (public, F1, docs/ARCHITECTURE.md §18): the membership prices from
 * the platform settings with real savings arithmetic, what membership
 * unlocks, how billing works and an FAQ. While samples are on show, a note
 * first says that most or some listings are samples (§17). The call to action
 * depends on the viewer; staff, sample accounts and members never see a
 * purchase button.
 */
export default async function PricingPage() {
  const [viewer, overview] = await Promise.all([getPublicViewer(), loadSafely("pricing.overview", loadPricing)]);
  const cta = pricingCtaFor(viewer, { checkoutOpen: isPaymentsConfigured() });

  return (
    <Container size="lg" className="py-8 md:py-12">
      <PageHeader
        size="marketing"
        title="Pricing"
        description="One FORGE membership for clients and freelancers. Pay for a month or a year at a time; nothing is charged automatically."
      />
      {!overview.ok ? (
        <SectionUnavailable retryHref="/pricing" title="Prices are temporarily unavailable" />
      ) : (
        <div className="space-y-12">
          <div className="space-y-4">
            {overview.data.sampleNotice ? (
              <Alert variant="info" role="note">
                <InfoIcon aria-hidden />
                <AlertTitle>{overview.data.sampleNotice.title}</AlertTitle>
                <AlertDescription>{overview.data.sampleNotice.body}</AlertDescription>
              </Alert>
            ) : null}
            <ViewerCta cta={cta} />
            <PricingPlans pricing={overview.data.pricing} cta={cta} />
            <p className="type-caption text-muted-foreground">
              {taxText(overview.data.pricing)} Monthly and annual are the same membership with the same limits.
            </p>
          </div>

          <Section size="marketing" title="What membership unlocks" description="Limits come from the current membership terms and apply to every member.">
            <MembershipUnlocks pricing={overview.data.pricing} />
            <p className="mt-4 text-muted-foreground">
              Without a membership you can still create an account, set up your profile and portfolio, and manage your settings.
            </p>
          </Section>

          <Section size="marketing" title="How billing works">
            <div className={cn("rounded-xl border bg-card p-5 shadow-2xs sm:p-6", PROSE_CLASS)}>
              <ul>
                {RENEWAL_TERMS.map((term) => (
                  <li key={term}>{term}</li>
                ))}
              </ul>
              <p>{PROCESSOR_NOTE}</p>
              <p>
                Read the <Link href="/refund-policy">refund policy</Link> and the <Link href="/terms">terms</Link> for the details, or{" "}
                <Link href="/contact?topic=billing">contact us</Link> with a billing question.
              </p>
            </div>
          </Section>

          <Section id="faq" size="marketing" title="Questions about membership" className="scroll-mt-24">
            <FaqList items={faqItems(overview.data.pricing)} />
          </Section>
        </div>
      )}
    </Container>
  );
}
