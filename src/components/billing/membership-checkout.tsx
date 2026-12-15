import type { Route } from "next";
import Link from "next/link";
import { BadgeCheckIcon, ClockIcon, InfoIcon, LockIcon, MailWarningIcon, ReceiptTextIcon, ShieldCheckIcon } from "lucide-react";
import { CHECKOUT_CLOSED_NOTE, checkoutStatusHref, limitsText, PROCESSOR_NOTE, RENEWAL_TERMS } from "@/components/billing/copy";
import { PlanOptions } from "@/components/billing/plan-options";
import { ResendVerificationButton } from "@/components/layout/resend-verification-button";
import { sampleMarketplaceNotice } from "@/components/marketplace/sample-copy";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import type { SubscriptionPlan } from "@/lib/domain/enums";
import { formatDate } from "@/lib/format";
import { cn } from "@/lib/utils";
import { getViewer, type Viewer } from "@/server/auth/viewer";
import { getMembershipOverview } from "@/server/services/billing/membership";
import type { MembershipOverviewDTO } from "@/server/services/billing/types";
import { getSampleDisclosure, type SampleShare } from "@/server/services/public/sample-disclosure";

export interface MembershipCheckoutProps {
  /** Where to go once the membership is active. */
  next: Route;
  context: "onboarding" | "membership";
  /** Preselected billing period (`?plan=`). */
  plan?: SubscriptionPlan;
  /**
   * The page already explains how to verify the email address (the setup
   * wizard's step 9), so this component leaves out its own notice. Checkout
   * stays disabled until the address is verified either way.
   */
  hideEmailNotice?: boolean;
  className?: string;
}

const FREELANCER_BENEFITS = [
  "Apply to jobs and answer invitations from clients",
  "Message clients, agree contracts and deliver milestones",
  "Appear in freelancer search with your profile and portfolio",
] as const;

const CLIENT_BENEFITS = [
  "Post jobs and invite freelancers to apply",
  "Review proposals, message freelancers and hire",
  "Agree contracts, approve milestones and record payments",
] as const;

/**
 * Plan comparison, benefits, renewal terms and checkout for both roles
 * (docs/ARCHITECTURE.md §18, §22). Rendered by `/membership` and by the setup
 * wizard's membership step. Explains plainly when checkout is closed, when the
 * email address is not verified yet, and when the account needs no
 * membership. Purchase buttons stay disabled in those cases.
 */
export async function MembershipCheckout({ next, context, plan, hideEmailNotice = false, className }: MembershipCheckoutProps) {
  const viewer = await getViewer();
  if (!viewer) {
    return (
      <Alert variant="info" className={className}>
        <LockIcon aria-hidden />
        <AlertTitle>Sign in to choose a membership</AlertTitle>
        <AlertDescription>
          <Button asChild size="sm" variant="outline" className="mt-2">
            <Link href={`/login?next=${encodeURIComponent(`/membership?next=${encodeURIComponent(next)}`)}` as Route}>Sign in</Link>
          </Button>
        </AlertDescription>
      </Alert>
    );
  }
  if (viewer.role === "ADMIN" || viewer.role === "SUPER_ADMIN") {
    return (
      <Alert variant="info" className={className}>
        <ShieldCheckIcon aria-hidden />
        <AlertTitle>Staff accounts need no membership</AlertTitle>
        <AlertDescription>Admin and Super Admin accounts use FORGE without paying. Memberships are for client and freelancer accounts.</AlertDescription>
      </Alert>
    );
  }
  if (viewer.isDemo) {
    return (
      <Alert variant="info" className={className}>
        <ShieldCheckIcon aria-hidden />
        <AlertTitle>This is a sample account</AlertTitle>
        <AlertDescription>
          Sample accounts show how FORGE works and never pay. Create your own account to become a member.
        </AlertDescription>
      </Alert>
    );
  }

  const [overview, sampleDisclosure] = await Promise.all([getMembershipOverview(viewer), getSampleDisclosure()]);
  return (
    <MembershipCheckoutPanel
      viewer={viewer}
      overview={overview}
      sampleDisclosure={sampleDisclosure}
      next={next}
      context={context}
      plan={plan}
      hideEmailNotice={hideEmailNotice}
      className={className}
    />
  );
}

export interface MembershipCheckoutPanelProps extends MembershipCheckoutProps {
  viewer: Pick<Viewer, "role" | "email" | "emailVerified" | "supportView">;
  overview: MembershipOverviewDTO;
  /** Section heading (defaults by context). */
  title?: string;
  /**
   * `getSampleDisclosure()`: while it is not null, say plainly before any
   * purchase that most or some listings are samples members can't act on (§17).
   */
  sampleDisclosure?: SampleShare | null;
}

/** The checkout for a client or freelancer whose overview the page already loaded (billing pages). */
export function MembershipCheckoutPanel({
  viewer,
  overview,
  next,
  context,
  plan,
  title,
  sampleDisclosure = null,
  hideEmailNotice = false,
  className,
}: MembershipCheckoutPanelProps) {
  const { membership, checkout, renewal, pricing, limits } = overview;
  const sampleNotice = sampleDisclosure ? sampleMarketplaceNotice(sampleDisclosure) : null;
  const limitCopy = limitsText(limits);
  const benefits = viewer.role === "CLIENT" ? [limitCopy.openJobs, ...CLIENT_BENEFITS] : [limitCopy.proposals, ...FREELANCER_BENEFITS];
  const purchaseDisabled = !checkout.open || !viewer.emailVerified || !renewal.allowed;
  const taxNote =
    overview.tax.ratePercent > 0
      ? overview.tax.included
        ? `Prices include ${overview.tax.ratePercent}% tax.`
        : `Prices shown include ${overview.tax.ratePercent}% tax, added to the plan price.`
      : null;

  return (
    <section aria-labelledby="membership-checkout-heading" className={cn("flex flex-col gap-6", className)}>
      <div className="flex flex-col gap-2">
        <h2 id="membership-checkout-heading" className="type-title-3">
          {title ?? (context === "onboarding" ? "Choose your membership" : "FORGE membership")}
        </h2>
        <p className="text-muted-foreground">
          One membership with everything FORGE offers. Pick how long to pay for: a month at a time, or a year at once.
        </p>
      </div>

      {sampleNotice ? (
        <Alert variant="info">
          <InfoIcon aria-hidden />
          <AlertTitle>{sampleNotice.title}</AlertTitle>
          <AlertDescription>{sampleNotice.body}</AlertDescription>
        </Alert>
      ) : null}

      {!checkout.open ? (
        <Alert variant="warning">
          <LockIcon aria-hidden />
          <AlertTitle>Checkout is not open yet</AlertTitle>
          <AlertDescription>
            {CHECKOUT_CLOSED_NOTE} The prices and terms below are the ones that apply.
          </AlertDescription>
        </Alert>
      ) : null}

      {!viewer.emailVerified && !hideEmailNotice ? (
        <Alert variant="warning">
          <MailWarningIcon aria-hidden />
          <AlertTitle>Verify your email address first</AlertTitle>
          <AlertDescription className="flex flex-col gap-2">
            <span>
              Receipts and invoices go to {viewer.email}, so payments need a verified address. Open the link we emailed you, then come
              back to this page.
            </span>
            <ResendVerificationButton disabled={Boolean(viewer.supportView)} />
          </AlertDescription>
        </Alert>
      ) : null}

      {membership.status === "PENDING" && membership.pendingTransactionId ? (
        <Alert variant="info">
          <ClockIcon aria-hidden />
          <AlertTitle>A payment may still be on its way</AlertTitle>
          <AlertDescription className="flex flex-col gap-2">
            <span>If you completed a payment, Razorpay can take a few minutes to confirm it. Check its status before paying again.</span>
            <Button asChild size="sm" variant="outline" className="w-fit">
              <Link href={checkoutStatusHref(membership.pendingTransactionId, next)}>Check payment status</Link>
            </Button>
          </AlertDescription>
        </Alert>
      ) : null}

      {membership.status === "FAILED" && overview.lastFailureReason ? (
        <Alert variant="destructive">
          <AlertTitle>Your last checkout did not complete</AlertTitle>
          <AlertDescription>
            {overview.lastFailureReason}
            {checkout.open ? " You can try again below." : ""}
          </AlertDescription>
        </Alert>
      ) : null}

      {/* A date to buy from only while checkout is open: it may still be closed then (§18). */}
      {checkout.open && membership.status === "ACTIVE" && !renewal.allowed && membership.periodEnd && renewal.opensAt ? (
        <Alert variant="success">
          <BadgeCheckIcon aria-hidden />
          <AlertTitle>Your membership is paid until {formatDate(membership.periodEnd)}</AlertTitle>
          <AlertDescription>You can buy your next period from {formatDate(renewal.opensAt)}, up to 31 days before the end.</AlertDescription>
        </Alert>
      ) : null}

      <PlanOptions
        plans={overview.plans}
        pricing={pricing}
        initialPlan={plan}
        next={next}
        disabled={purchaseDisabled}
        taxNote={taxNote}
      />

      <div className="grid gap-6 md:grid-cols-2">
        <div className="flex flex-col gap-2">
          <h3 className="type-title-4">What members can do</h3>
          <ul className="flex flex-col gap-1.5">
            {benefits.map((benefit) => (
              <li key={benefit} className="flex gap-2">
                <BadgeCheckIcon className="mt-0.5 size-4 shrink-0 text-success" aria-hidden />
                <span>{benefit}</span>
              </li>
            ))}
          </ul>
        </div>
        <div className="flex flex-col gap-2">
          <h3 className="type-title-4">How renewal works</h3>
          <ul className="flex flex-col gap-1.5">
            {RENEWAL_TERMS.map((term) => (
              <li key={term} className="flex gap-2">
                <ReceiptTextIcon className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
                <span>{term}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>
      <p className="type-caption text-muted-foreground">{PROCESSOR_NOTE}</p>
    </section>
  );
}
