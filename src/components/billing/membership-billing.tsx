import type { Route } from "next";
import Link from "next/link";
import { InfoIcon } from "lucide-react";
import { MembershipCheckoutPanel } from "@/components/billing/membership-checkout";
import { MembershipSummary } from "@/components/billing/membership-summary";
import { InvoiceList, MembershipHistoryTable } from "@/components/billing/payment-history-table";
import { Section } from "@/components/shared/section";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import type { SubscriptionPlan } from "@/lib/domain/enums";
import type { Viewer } from "@/server/auth/viewer";
import { listInvoicesForUser } from "@/server/services/billing/invoices";
import { getMembershipOverview } from "@/server/services/billing/membership";
import { showDemoDisclosures } from "@/server/services/settings/demo";

export const PLANS_ANCHOR = "plans";

export interface MembershipBillingProps {
  viewer: Viewer;
  /** The page this renders on (/dashboard/subscription or /client/payments). */
  billingPath: Route;
  /** Preselected billing period from `?plan=`. */
  plan?: SubscriptionPlan;
}

/**
 * Membership billing for a client or freelancer: summary with cancel and
 * resume, renewal or purchase, membership payment history and invoices.
 * Membership payments are listed apart from milestone payments (§21).
 */
export async function MembershipBilling({ viewer, billingPath, plan }: MembershipBillingProps) {
  if (viewer.isDemo) {
    return (
      <Alert variant="info">
        <InfoIcon aria-hidden />
        <AlertTitle>Demo accounts never pay</AlertTitle>
        <AlertDescription>
          This account explores FORGE&apos;s simulated marketplace, so it has no membership payments or invoices. Create your own account
          to become a member.
        </AlertDescription>
      </Alert>
    );
  }

  // §17: the sample-listing note follows the disclosure gate (demo mode on and demo data present), never the raw setting.
  const [overview, invoices, demoNotice] = await Promise.all([
    getMembershipOverview(viewer),
    listInvoicesForUser(viewer.id),
    showDemoDisclosures(),
  ]);
  const active = overview.membership.status === "ACTIVE";
  const seePlans = (
    <Button asChild size="sm" variant="outline">
      <Link href={`${billingPath}#${PLANS_ANCHOR}` as Route}>See plans</Link>
    </Button>
  );

  return (
    <div className="flex flex-col gap-8">
      <MembershipSummary overview={overview} billingPath={billingPath} plansAnchor={PLANS_ANCHOR} />

      <div id={PLANS_ANCHOR} className="scroll-mt-20 rounded-lg border bg-card p-4 shadow-2xs sm:p-6">
        <MembershipCheckoutPanel
          viewer={viewer}
          overview={overview}
          demoMode={demoNotice}
          next={billingPath}
          context="membership"
          plan={plan}
          title={!overview.checkout.open ? "Membership plans" : active ? "Renew your membership" : "Choose a plan"}
        />
      </div>

      <Section
        title="Membership payments"
        description="Your latest 24 membership checkouts, including ones that did not go through."
      >
        <MembershipHistoryTable items={overview.history} emptyAction={seePlans} />
      </Section>

      <Section title="Invoices" description="Your latest 50 invoices. Open one to view or print it.">
        <InvoiceList invoices={invoices} emptyAction={seePlans} />
      </Section>
    </div>
  );
}
