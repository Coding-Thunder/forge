import type { Metadata } from "next";
import Link from "next/link";
import { BadgeCheckIcon } from "lucide-react";
import { MembershipCheckout } from "@/components/billing/membership-checkout";
import { PageHeader } from "@/components/shared/page-header";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { formatDate } from "@/lib/format";
import { requireViewer } from "@/server/auth/viewer";
import { billingPathFor } from "@/server/services/billing/shared";
import { firstParam, membershipNextPath, planFromQuery } from "@/server/services/billing/navigation";
import { isPaymentsConfigured } from "@/lib/env";

export const metadata: Metadata = {
  title: "Membership",
  description: "Choose a FORGE membership for clients and freelancers: monthly or annual, prepaid, with no automatic charges.",
  robots: { index: false, follow: false },
};

/**
 * Plans, checkout and membership state (§18): the Payment Shield's redirect
 * target. `?next=` is where to continue once the membership is active and
 * `?plan=monthly|annual` preselects a billing period.
 */
export default async function MembershipPage({ searchParams }: PageProps<"/membership">) {
  const viewer = await requireViewer({ allowIncompleteOnboarding: true, membership: "exempt" });
  const query = await searchParams;
  const next = membershipNextPath(viewer, firstParam(query.next));
  const plan = planFromQuery(firstParam(query.plan));
  const isMemberRole = viewer.role === "CLIENT" || viewer.role === "FREELANCER";
  const { membership } = viewer;
  const active = isMemberRole && !viewer.isDemo && membership.status === "ACTIVE" && membership.periodEnd;
  // Staff and demo accounts use FORGE without a membership: they only need a way on.
  const accessWithoutMembership = membership.hasAccess && !active;

  return (
    <>
      <PageHeader
        title="Membership"
        description="Clients and freelancers use the marketplace with a FORGE membership. Pay for a month or a year at a time; nothing is charged automatically."
      />
      <div className="flex flex-col gap-8">
        {active && membership.periodEnd ? (
          <Alert variant="success">
            <BadgeCheckIcon aria-hidden />
            <AlertTitle>
              Your membership is active until {formatDate(membership.periodEnd)}
              {membership.cancelAtPeriodEnd ? " (cancelled, no renewal reminders)" : ""}
            </AlertTitle>
            <AlertDescription className="flex flex-col gap-2">
              <span>
                {isPaymentsConfigured()
                  ? "You can carry on where you left off, or renew below once the renewal window opens."
                  : "You can carry on where you left off. Membership checkout is not open yet, so renewal opens once payments do."}
              </span>
              <div className="flex flex-wrap gap-2">
                <Button asChild size="sm">
                  <Link href={next}>Continue</Link>
                </Button>
                <Button asChild size="sm" variant="outline">
                  <Link href={billingPathFor(viewer.role)}>Manage membership</Link>
                </Button>
              </div>
            </AlertDescription>
          </Alert>
        ) : null}
        <MembershipCheckout next={next} context="membership" plan={plan} />
        {accessWithoutMembership ? (
          <div>
            <Button asChild>
              <Link href={next}>Continue</Link>
            </Button>
          </div>
        ) : null}
      </div>
    </>
  );
}
