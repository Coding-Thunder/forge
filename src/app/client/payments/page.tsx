import type { Metadata, Route } from "next";
import Link from "next/link";
import { LockIcon } from "lucide-react";
import { ClientSpendingCards } from "@/components/billing/earnings-summary";
import { MembershipBilling, PLANS_ANCHOR } from "@/components/billing/membership-billing";
import { MilestonePaymentHistoryTable } from "@/components/billing/payment-history-table";
import { UnpaidMilestones } from "@/components/billing/unpaid-milestones";
import { PATHS, toRoute } from "@/components/layout/nav";
import { PageHeader } from "@/components/shared/page-header";
import { Section } from "@/components/shared/section";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { requireRole, type Viewer } from "@/server/auth/viewer";
import { getClientSpendingSummary, listApprovedUnpaidMilestones, listMilestonePaymentHistory } from "@/server/services/billing/earnings";
import { firstParam, planFromQuery } from "@/server/services/billing/navigation";
import { checkoutAvailability } from "@/server/services/billing/shared";

export const metadata: Metadata = { title: "Payments and billing" };

const BILLING_PATH = toRoute(PATHS.client.payments);

/** Milestone payments for members: what is approved and unpaid, totals and history (§21). */
async function MilestonePayments({ viewer }: { viewer: Viewer }) {
  const [summary, unpaid, history] = await Promise.all([
    getClientSpendingSummary(viewer.id),
    listApprovedUnpaidMilestones(viewer.id),
    listMilestonePaymentHistory(viewer.id),
  ]);
  const checkout = checkoutAvailability();
  return (
    <div className="flex flex-col gap-8">
      <Section title="Milestone payments" description="Project payments to freelancers. They are separate from your membership.">
        <ClientSpendingCards summary={summary} />
      </Section>
      <Section title="Approved, not yet paid" description="Pay through FORGE where the contract allows it, or record a payment you made directly.">
        <UnpaidMilestones milestones={unpaid} checkoutOpen={checkout.open} checkoutClosedMessage={checkout.message} />
      </Section>
      <Section title="Payments made through FORGE" description="Milestones you paid with Razorpay, with refunds and invoices (the latest 50).">
        <MilestonePaymentHistoryTable
          rows={history}
          emptyAction={
            <Button asChild size="sm" variant="outline">
              <Link href="/client/contracts">View contracts</Link>
            </Button>
          }
        />
      </Section>
    </div>
  );
}

/** Client payments: membership billing for everyone; milestone payments only for members (§18, §24). */
export default async function ClientPaymentsPage({ searchParams }: PageProps<"/client/payments">) {
  const viewer = await requireRole("CLIENT", { membership: "exempt" });
  const query = await searchParams;
  const hasAccess = viewer.membership.hasAccess;

  return (
    <>
      <PageHeader
        title="Payments and billing"
        description="Your FORGE membership and invoices, and the milestone payments you make to freelancers."
      />
      <div className="flex flex-col gap-10">
        {hasAccess ? (
          <MilestonePayments viewer={viewer} />
        ) : (
          <Alert variant="info">
            <LockIcon aria-hidden />
            <AlertTitle>Milestone payments are for members</AlertTitle>
            <AlertDescription className="flex flex-col gap-2">
              <span>Hiring, contracts and milestone payments open with a membership. Your membership billing is below.</span>
              <Button asChild size="sm" className="w-fit">
                <Link href={`${BILLING_PATH}#${PLANS_ANCHOR}` as Route}>See plans</Link>
              </Button>
            </AlertDescription>
          </Alert>
        )}
        <section aria-labelledby="membership-billing-heading" className="flex flex-col gap-4">
          <h2 id="membership-billing-heading" className="type-title-3">
            Membership
          </h2>
          <MembershipBilling viewer={viewer} billingPath={BILLING_PATH} plan={planFromQuery(firstParam(query.plan))} />
        </section>
      </div>
    </>
  );
}
