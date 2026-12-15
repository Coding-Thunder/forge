import type { Metadata, Route } from "next";
import Link from "next/link";
import { BadgeCheckIcon, CircleAlertIcon, ClockIcon, SearchXIcon } from "lucide-react";
import { CheckoutStatusRefresher } from "@/components/billing/checkout-status-refresher";
import { PATHS, toRoute } from "@/components/layout/nav";
import { EmptyState } from "@/components/shared/empty-state";
import { KeyValueList } from "@/components/shared/key-value-list";
import { Money } from "@/components/shared/money";
import { PageHeader } from "@/components/shared/page-header";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { SUBSCRIPTION_PLAN_LABELS } from "@/lib/domain/enums";
import { formatDate, formatDateTime } from "@/lib/format";
import { isPaymentsConfigured } from "@/lib/env";
import { requireViewer, type Viewer } from "@/server/auth/viewer";
import { NotFoundError } from "@/server/errors";
import { getCheckoutStatus } from "@/server/services/billing/membership";
import { firstParam, membershipNextPath } from "@/server/services/billing/navigation";
import { billingPathFor } from "@/server/services/billing/shared";
import type { CheckoutStatusDTO } from "@/server/services/billing/types";

export const metadata: Metadata = {
  title: "Payment status",
  description: "The status of your FORGE membership payment.",
  robots: { index: false, follow: false },
};

const SUPPORT_HREF = toRoute(PATHS.contact);

async function loadStatus(viewer: Viewer, transactionId: string): Promise<CheckoutStatusDTO | null> {
  try {
    return await getCheckoutStatus(viewer, transactionId);
  } catch (error) {
    if (error instanceof NotFoundError) return null;
    throw error;
  }
}

/**
 * A membership checkout's state from the server (§21): waiting (refreshes
 * itself every 3 seconds for up to 2 minutes), active (continue to `next`),
 * or failed (try again). Only the person who started the checkout sees it.
 */
export default async function MembershipStatusPage({ searchParams }: PageProps<"/membership/status">) {
  const viewer = await requireViewer({ allowIncompleteOnboarding: true, membership: "exempt" });
  const query = await searchParams;
  const rawNext = firstParam(query.next);
  const next = membershipNextPath(viewer, rawNext);
  const transactionId = firstParam(query.tx);
  const status = transactionId ? await loadStatus(viewer, transactionId) : null;
  const retryHref = toRoute(`${PATHS.membership}?next=${encodeURIComponent(next)}${status?.plan ? `&plan=${status.plan.toLowerCase()}` : ""}`);

  if (!status) {
    return (
      <>
        <PageHeader title="Payment status" />
        <EmptyState
          icon={SearchXIcon}
          title="We could not find this checkout"
          description="The link may be incomplete, or the checkout belongs to another account. Your membership page shows every payment you made."
          action={
            <Button asChild>
              <Link href={toRoute(PATHS.membership)}>Go to membership</Link>
            </Button>
          }
        />
      </>
    );
  }

  const details = (
    <KeyValueList
      layout="grid"
      columns={3}
      items={[
        { label: "Amount", value: <Money amount={status.amount} /> },
        { label: "Billing period", value: status.plan ? SUBSCRIPTION_PLAN_LABELS[status.plan] : "Membership" },
        { label: "Started", value: <time dateTime={status.createdAt}>{formatDateTime(status.createdAt)}</time> },
      ]}
    />
  );

  return (
    <>
      <PageHeader title="Payment status" />
      <div className="flex flex-col gap-6">
        {status.status === "CAPTURED" ? (
          <>
            {status.transactionStatus === "REFUNDED" ? (
              <Alert variant="info">
                <CircleAlertIcon aria-hidden />
                <AlertTitle>This payment was refunded</AlertTitle>
                <AlertDescription>
                  FORGE refunded this payment in full, so the membership period it paid for was removed. Your billing page shows the
                  details.
                </AlertDescription>
              </Alert>
            ) : (
              <Alert variant="success">
                <BadgeCheckIcon aria-hidden />
                <AlertTitle>
                  {status.membership.status === "ACTIVE" && status.membership.periodEnd
                    ? `Payment received. Your membership is active until ${formatDate(status.membership.periodEnd)}.`
                    : "Payment received."}
                </AlertTitle>
                <AlertDescription>A receipt is on its way to your email address, and the invoice is in your account.</AlertDescription>
              </Alert>
            )}
            {details}
            <div className="flex flex-wrap gap-2">
              <Button asChild>
                <Link href={next}>Continue</Link>
              </Button>
              {status.invoiceId ? (
                <Button asChild variant="outline">
                  <Link href={`/invoices/${status.invoiceId}` as Route}>View invoice</Link>
                </Button>
              ) : null}
              <Button asChild variant="ghost">
                <Link href={billingPathFor(viewer.role)}>Billing and invoices</Link>
              </Button>
            </div>
          </>
        ) : null}

        {status.status === "PENDING" ? (
          <>
            <Alert variant="info">
              <ClockIcon aria-hidden />
              <AlertTitle>Waiting for Razorpay to confirm your payment</AlertTitle>
              <AlertDescription>
                Your membership starts as soon as the payment is confirmed. Nothing is unlocked before then, and you do not need to pay
                again.
              </AlertDescription>
            </Alert>
            {details}
            <CheckoutStatusRefresher transactionId={status.transactionId} supportHref={SUPPORT_HREF} />
          </>
        ) : null}

        {status.status === "FAILED" ? (
          <>
            {status.superseded ? (
              <Alert variant="info">
                <CircleAlertIcon aria-hidden />
                <AlertTitle>This checkout was replaced by a newer one</AlertTitle>
                <AlertDescription>
                  You started another checkout, so this one closed. If you paid here anyway, the payment still counts: your membership is
                  extended by the period you paid for once Razorpay confirms it.
                </AlertDescription>
              </Alert>
            ) : (
              <Alert variant="destructive">
                <CircleAlertIcon aria-hidden />
                <AlertTitle>The payment did not go through</AlertTitle>
                <AlertDescription>
                  {status.failureReason ?? "Razorpay did not complete the payment."} Your membership was not changed. If your bank shows a
                  charge for this attempt, contact support.
                </AlertDescription>
              </Alert>
            )}
            {details}
            <div className="flex flex-wrap gap-2">
              <Button asChild>
                <Link href={retryHref}>{status.superseded || !isPaymentsConfigured() ? "Go to membership" : "Try again"}</Link>
              </Button>
              <Button asChild variant="outline">
                <Link href={SUPPORT_HREF}>Contact support</Link>
              </Button>
            </div>
          </>
        ) : null}
      </div>
    </>
  );
}
