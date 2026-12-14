import type { Route } from "next";
import Link from "next/link";
import { BadgeCheckIcon, CalendarClockIcon, ClockIcon, GiftIcon } from "lucide-react";
import { CHECKOUT_CLOSED_NOTE, checkoutStatusHref } from "@/components/billing/copy";
import { MembershipControls } from "@/components/billing/membership-controls";
import { KeyValueList, type KeyValueItem } from "@/components/shared/key-value-list";
import { Section } from "@/components/shared/section";
import { StatusBadge } from "@/components/shared/status-badge";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { SUBSCRIPTION_PLAN_LABELS, SUBSCRIPTION_SOURCE_LABELS } from "@/lib/domain/enums";
import { formatDate } from "@/lib/format";
import type { MembershipOverviewDTO } from "@/server/services/billing/types";

export interface MembershipSummaryProps {
  overview: MembershipOverviewDTO;
  /** This billing page, for the status link's `next` and the renewal anchor. */
  billingPath: Route;
  /** Id of the plans section on the same page ("Renew" scrolls there). */
  plansAnchor: string;
}

function periodLabel(status: MembershipOverviewDTO["membership"]["status"], cancelled: boolean): string {
  if (status === "ACTIVE") return cancelled ? "Access until" : "Paid until";
  return "Ended on";
}

/**
 * The account's membership at a glance: status, billing period, how it was
 * funded, when the paid period ends, and cancel or resume. States plainly that
 * nothing renews or is charged automatically. While checkout is closed (§21)
 * it offers no way to pay or renew and says why instead.
 */
export function MembershipSummary({ overview, billingPath, plansAnchor }: MembershipSummaryProps) {
  const { membership, renewal } = overview;
  const active = membership.status === "ACTIVE";
  const checkoutOpen = overview.checkout.open;
  const items: KeyValueItem[] = [
    { label: "Status", value: <StatusBadge kind="membership" status={membership.status} /> },
    { label: "Billing period", value: membership.plan ? SUBSCRIPTION_PLAN_LABELS[membership.plan] : null },
    {
      label: "Funded by",
      value: membership.source ? SUBSCRIPTION_SOURCE_LABELS[membership.source] : null,
      hint: membership.source === "COMPLIMENTARY" ? "Granted by FORGE, no payment taken" : undefined,
    },
  ];
  if (membership.periodEnd && (active || membership.status === "EXPIRED")) {
    items.push({
      label: periodLabel(membership.status, membership.cancelAtPeriodEnd),
      value: <time dateTime={membership.periodEnd}>{formatDate(membership.periodEnd)}</time>,
    });
  }
  if (active) {
    items.push({
      label: "Renewal",
      value: membership.cancelAtPeriodEnd ? "Cancelled, no reminders" : "Manual, reminder 3 days before the end",
    });
  }

  return (
    <Section
      variant="card"
      title="Your membership"
      description="Prepaid periods. Nothing renews or is charged automatically."
      actions={
        active && membership.periodEnd ? (
          <MembershipControls periodEnd={membership.periodEnd} cancelAtPeriodEnd={membership.cancelAtPeriodEnd} />
        ) : null
      }
      contentClassName="flex flex-col gap-4"
    >
      <KeyValueList items={items} layout="grid" columns={3} emptyValue="Not yet" />

      {active && membership.cancelAtPeriodEnd && membership.periodEnd ? (
        <Alert variant="info">
          <CalendarClockIcon aria-hidden />
          <AlertTitle>Your membership is cancelled</AlertTitle>
          <AlertDescription>
            You keep full access until {formatDate(membership.periodEnd)}. Choose &quot;Keep my membership&quot; to undo this before then.
          </AlertDescription>
        </Alert>
      ) : null}

      {active && membership.renewalDueSoon && !membership.cancelAtPeriodEnd && membership.periodEnd ? (
        <Alert variant="warning">
          <CalendarClockIcon aria-hidden />
          <AlertTitle>Your membership ends on {formatDate(membership.periodEnd)}</AlertTitle>
          {checkoutOpen ? (
            <AlertDescription className="flex flex-col gap-2">
              <span>Renew to keep access. The new period starts when the current one ends.</span>
              <Button asChild size="sm" className="w-fit">
                <Link href={`${billingPath}#${plansAnchor}` as Route}>Renew membership</Link>
              </Button>
            </AlertDescription>
          ) : (
            <AlertDescription>Membership checkout is not open yet, so renewal opens once payments do.</AlertDescription>
          )}
        </Alert>
      ) : null}

      {active && checkoutOpen && !membership.renewalDueSoon && renewal.allowed && !membership.cancelAtPeriodEnd ? (
        <p className="type-caption text-muted-foreground">
          <BadgeCheckIcon className="mr-1 inline size-3.5 align-[-2px] text-success" aria-hidden />
          You can renew now. The new period starts when the current one ends.
        </p>
      ) : null}

      {membership.source === "COMPLIMENTARY" && active ? (
        <p className="type-caption text-muted-foreground">
          <GiftIcon className="mr-1 inline size-3.5 align-[-2px]" aria-hidden />
          Paying for a period adds it after your complimentary access ends.
        </p>
      ) : null}

      {membership.status === "PENDING" && membership.pendingTransactionId ? (
        <Alert variant="info">
          <ClockIcon aria-hidden />
          <AlertTitle>Your payment is being confirmed</AlertTitle>
          <AlertDescription className="flex flex-col gap-2">
            <span>Access starts as soon as Razorpay confirms the payment. You do not need to pay again.</span>
            <Button asChild size="sm" variant="outline" className="w-fit">
              <Link href={checkoutStatusHref(membership.pendingTransactionId, billingPath)}>Check payment status</Link>
            </Button>
          </AlertDescription>
        </Alert>
      ) : null}

      {!active && membership.status !== "PENDING" && !checkoutOpen ? (
        <p className="type-caption text-muted-foreground">{CHECKOUT_CLOSED_NOTE} The prices and terms are below.</p>
      ) : null}

      {!active && membership.status !== "PENDING" && checkoutOpen ? (
        <div className="flex flex-wrap items-center gap-2">
          <Button asChild size="sm">
            <Link href={`${billingPath}#${plansAnchor}` as Route}>
              {membership.status === "EXPIRED" ? "Renew membership" : "Choose a plan"}
            </Link>
          </Button>
          <span className="type-caption text-muted-foreground">
            {membership.status === "EXPIRED"
              ? "Your profile and settings stay open. Renew to use the marketplace again."
              : "Members use the full marketplace. Your profile and settings work without a membership."}
          </span>
        </div>
      ) : null}
    </Section>
  );
}
