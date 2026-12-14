import type { Metadata } from "next";
import Link from "next/link";
import { BadgeCheckIcon, FlaskConicalIcon, InfoIcon } from "lucide-react";
import { DEMO_MARKETPLACE_NOTE, PROCESSOR_NOTE, RENEWAL_TERMS, TEST_MODE_NOTE } from "@/components/billing/copy";
import { FaqList, type FaqItem } from "@/components/marketing/faq-list";
import { PROSE_CLASS } from "@/components/marketing/legal-document";
import { MembershipUnlocks, PricingPlans } from "@/components/marketing/pricing-plans";
import { taxText } from "@/components/marketing/pricing-copy";
import { SectionUnavailable } from "@/components/marketing/section-unavailable";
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
  loadSafely,
  pricingCtaFor,
  type PricingCta,
  type PricingOverviewDTO,
} from "@/server/services/public";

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
            We email you 3 days before your membership ends. Nothing is charged automatically: to continue, you renew yourself.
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
          Jobs, proposals, contracts and messages pause. Your profile and your history stay in your account, and you can renew at
          any time to pick up where you left off.
        </p>
      ),
    },
    {
      id: "refunds",
      question: "Can I get a refund?",
      answer: (
        <p>
          Refunds are explained in the <Link href="/refund-policy">refund policy</Link>. A refunded payment ends the period it paid
          for straight away.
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
    {
      id: "test-mode",
      question: "What is test mode?",
      answer: (
        <p>
          Before live payments open, FORGE can run checkout in Razorpay test mode. No real money is charged in test mode, and test
          memberships never count once live payments start. Every page that takes a payment says so clearly while test mode is on.
        </p>
      ),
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
 * Pricing (public, F1, docs/ARCHITECTURE.md §18): the membership prices from
 * the platform settings with real savings arithmetic, what membership
 * unlocks, how billing works and an FAQ. The call to action depends on the
 * viewer; staff, demo accounts and members never see a purchase button.
 */
export default async function PricingPage() {
  const [viewer, overview] = await Promise.all([getPublicViewer(), loadSafely("pricing.overview", getPricingOverview)]);
  const cta = pricingCtaFor(viewer);

  return (
    <Container size="lg" className="py-8 md:py-12">
      <PageHeader
        title="Pricing"
        description="One FORGE membership for clients and freelancers. Pay for a month or a year at a time; nothing is charged automatically."
      />
      {!overview.ok ? (
        <SectionUnavailable retryHref="/pricing" title="Prices are temporarily unavailable" />
      ) : (
        <div className="space-y-12">
          <div className="space-y-4">
            {overview.data.demoMode ? (
              <Alert variant="info" role="note">
                <InfoIcon aria-hidden />
                <AlertTitle>The marketplace includes sample data</AlertTitle>
                <AlertDescription>{DEMO_MARKETPLACE_NOTE}</AlertDescription>
              </Alert>
            ) : null}
            {overview.data.testMode ? (
              <Alert variant="warning" role="note">
                <FlaskConicalIcon aria-hidden />
                <AlertTitle>Test mode</AlertTitle>
                <AlertDescription>{TEST_MODE_NOTE}</AlertDescription>
              </Alert>
            ) : null}
            <ViewerCta cta={cta} />
            <PricingPlans pricing={overview.data} cta={cta} />
            <p className="type-caption text-muted-foreground">
              {taxText(overview.data)} Monthly and annual are the same membership with the same limits.
            </p>
          </div>

          <Section title="What membership unlocks" description="Limits come from the current membership terms and apply to every member.">
            <MembershipUnlocks pricing={overview.data} />
            <p className="mt-4 text-muted-foreground">
              Without a membership you can still create an account, set up your profile and portfolio, and manage your settings.
            </p>
          </Section>

          <Section title="How billing works">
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

          <Section id="faq" title="Questions about membership" className="scroll-mt-24">
            <FaqList items={faqItems(overview.data)} />
          </Section>
        </div>
      )}
    </Container>
  );
}
