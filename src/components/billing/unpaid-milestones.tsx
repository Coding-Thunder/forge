import type { Route } from "next";
import Link from "next/link";
import { CircleCheckBigIcon } from "lucide-react";
import { SimulatedBadge } from "@/components/billing/earnings-summary";
import { MilestonePayButton } from "@/components/billing/milestone-pay-button";
import { EmptyState } from "@/components/shared/empty-state";
import { Money } from "@/components/shared/money";
import { Button } from "@/components/ui/button";
import { formatDate } from "@/lib/format";
import type { UnpaidMilestoneDTO } from "@/server/services/billing/types";

export interface UnpaidMilestonesProps {
  milestones: UnpaidMilestoneDTO[];
  /** New Razorpay checkouts can start (`isPaymentsConfigured()`). */
  checkoutOpen: boolean;
  /** Shown instead of the pay button while checkout is closed. */
  checkoutClosedMessage: string | null;
}

function PayAction({ milestone, checkoutOpen, checkoutClosedMessage }: { milestone: UnpaidMilestoneDTO } & Omit<UnpaidMilestonesProps, "milestones">) {
  const contractHref = `/client/contracts/${milestone.contractId}` as Route;
  if (milestone.isDemo) {
    return (
      <p className="type-caption text-muted-foreground">
        This is a sample milestone in FORGE&apos;s simulated marketplace, so it can&apos;t be paid.
      </p>
    );
  }
  if (milestone.paymentMode === "OFF_PLATFORM") {
    return (
      <div className="flex flex-col items-start gap-1 sm:items-end">
        <Button asChild size="sm" variant="outline">
          <Link href={contractHref}>Record payment</Link>
        </Button>
        <span className="type-caption text-muted-foreground">Paid directly to the freelancer, then recorded on the contract</span>
      </div>
    );
  }
  if (milestone.checkoutPending) {
    return (
      <p className="type-caption text-muted-foreground sm:text-right">
        Razorpay is confirming a payment for this milestone. You do not need to pay again.
      </p>
    );
  }
  return (
    <div className="flex flex-col items-start gap-1 sm:items-end">
      <MilestonePayButton milestoneId={milestone.milestoneId} amount={milestone.amount} disabled={!checkoutOpen} />
      {!checkoutOpen && checkoutClosedMessage ? (
        <span className="type-caption text-muted-foreground">{checkoutClosedMessage}</span>
      ) : null}
    </div>
  );
}

/** A client's approved milestones that still need paying, oldest approval first. */
export function UnpaidMilestones({ milestones, checkoutOpen, checkoutClosedMessage }: UnpaidMilestonesProps) {
  if (milestones.length === 0) {
    return (
      <EmptyState
        icon={CircleCheckBigIcon}
        size="compact"
        title="Nothing to pay right now"
        description="Milestones you approve appear here until they are paid."
        action={
          <Button asChild size="sm" variant="outline">
            <Link href="/client/contracts">View contracts</Link>
          </Button>
        }
      />
    );
  }
  return (
    <ul className="divide-y overflow-hidden rounded-lg border bg-card shadow-2xs">
      {milestones.map((milestone) => (
        <li key={milestone.milestoneId} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex min-w-0 flex-col gap-1">
            <Link
              href={`/client/contracts/${milestone.contractId}` as Route}
              className="font-medium break-words text-foreground underline-offset-4 hover:underline"
            >
              {milestone.milestoneTitle}
            </Link>
            <span className="type-caption break-words text-muted-foreground">
              {milestone.contractTitle} · {milestone.freelancerName}
              {milestone.approvedAt ? ` · approved ${formatDate(milestone.approvedAt)}` : ""}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Money amount={milestone.amount} className="text-base font-medium" />
              {milestone.isDemo ? <SimulatedBadge /> : null}
            </span>
          </div>
          <PayAction milestone={milestone} checkoutOpen={checkoutOpen} checkoutClosedMessage={checkoutClosedMessage} />
        </li>
      ))}
    </ul>
  );
}
