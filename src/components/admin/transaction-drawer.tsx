"use client";

import type { Route } from "next";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CircleAlertIcon, ClipboardCheckIcon, ReceiptIcon, Undo2Icon } from "lucide-react";
import { ReasonDialog } from "@/components/admin/reason-dialog";
import { handleActionResult } from "@/components/forms/action-feedback";
import { ConfirmDialog } from "@/components/shared/confirm-dialog";
import { DemoBadge } from "@/components/shared/demo-badge";
import { KeyValueList } from "@/components/shared/key-value-list";
import { Money } from "@/components/shared/money";
import { StatusBadge } from "@/components/shared/status-badge";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import {
  PAYMENT_PROVIDER_LABELS,
  PAYMENT_REVIEW_REASON_LABELS,
  SUBSCRIPTION_PLAN_LABELS,
  TRANSACTION_KIND_LABELS,
} from "@/lib/domain/enums";
import { formatDate, formatDateTime } from "@/lib/format";
import { refundTransactionSchema } from "@/lib/validation/payments";
import { markPaymentReviewedAction, refundPaymentAction } from "@/server/actions/admin/payments";
import type { AdminTransactionDetailDTO } from "@/server/services/admin/payments";

/**
 * A captured payment flagged for review (§21): why, and "Mark as reviewed"
 * once an admin has decided (a refund, if any, is the separate action below).
 */
function PaymentReview({ transaction, canManage }: { transaction: AdminTransactionDetailDTO; canManage: boolean }) {
  const review = transaction.review;
  if (!review) return null;
  if (review.resolvedAt) {
    return (
      <p className="type-caption text-muted-foreground">
        Flagged for review on {formatDateTime(review.flaggedAt)}; reviewed on {formatDateTime(review.resolvedAt)}
        {review.resolvedBy ? ` by ${review.resolvedBy.fullName}` : ""}.
      </p>
    );
  }
  return (
    <Alert variant="warning">
      <CircleAlertIcon aria-hidden />
      <AlertTitle>Needs review</AlertTitle>
      <AlertDescription className="flex flex-col gap-2">
        <ul className="list-disc pl-4">
          {review.reasons.map((reason) => (
            <li key={reason}>{PAYMENT_REVIEW_REASON_LABELS[reason]}</li>
          ))}
        </ul>
        <span>
          The member kept the period this payment bought, at the price they paid. Refund it below if it should not stand, then
          mark it as reviewed.
        </span>
        {canManage ? (
          <ConfirmDialog
            trigger={
              <Button size="sm" variant="outline" className="w-fit">
                <ClipboardCheckIcon data-icon="inline-start" aria-hidden />
                Mark as reviewed
              </Button>
            }
            title="Mark this payment as reviewed?"
            description="It leaves the list of payments to review. Nothing is refunded or changed for the member."
            confirmLabel="Mark as reviewed"
            onConfirm={async () => handleActionResult(await markPaymentReviewedAction({ transactionId: transaction.id }))}
          />
        ) : null}
      </AlertDescription>
    </Alert>
  );
}

/** Transaction detail drawer on /admin/payments (opened by `?tx=<id>`). */
export function TransactionDrawer({
  transaction,
  closeHref,
  canRefund,
}: {
  transaction: AdminTransactionDetailDTO | null;
  closeHref: Route;
  canRefund: boolean;
}) {
  const router = useRouter();
  return (
    <Sheet
      open={transaction !== null}
      onOpenChange={(open) => {
        if (!open) router.replace(closeHref, { scroll: false });
      }}
    >
      <SheetContent className="w-full overflow-y-auto sm:max-w-lg">
        {transaction ? (
          <>
            <SheetHeader>
              <SheetTitle className="flex flex-wrap items-center gap-2">
                {TRANSACTION_KIND_LABELS[transaction.kind]}
                {transaction.isDemo ? <DemoBadge /> : null}
              </SheetTitle>
              <SheetDescription>
                <Money amount={transaction.amount} /> · {PAYMENT_PROVIDER_LABELS[transaction.provider]}
              </SheetDescription>
            </SheetHeader>
            <div className="space-y-6 px-4 pb-6">
              <div className="flex flex-wrap gap-2">
                <StatusBadge kind="transaction" status={transaction.status} />
                <StatusBadge kind="paymentEnvironment" status={transaction.environment} />
              </div>
              <PaymentReview transaction={transaction} canManage={canRefund} />
              <KeyValueList
                items={[
                  {
                    label: "Payer",
                    value: transaction.user ? (
                      <Link href={`/admin/users/${transaction.user.id}` as Route} className="hover:underline">
                        {transaction.user.fullName}
                      </Link>
                    ) : null,
                    hint: transaction.user?.email,
                  },
                  {
                    label: "Counterparty",
                    value: transaction.counterparty ? (
                      <Link href={`/admin/users/${transaction.counterparty.id}` as Route} className="hover:underline">
                        {transaction.counterparty.fullName}
                      </Link>
                    ) : null,
                  },
                  { label: "Created", value: formatDateTime(transaction.createdAt) },
                  { label: "Captured", value: transaction.capturedAt ? formatDateTime(transaction.capturedAt) : null },
                  { label: "Plan", value: transaction.plan ? SUBSCRIPTION_PLAN_LABELS[transaction.plan] : null },
                  { label: "Introductory price", value: transaction.plan ? (transaction.introApplied ? "Yes" : "No") : null },
                  {
                    label: "Period bought",
                    value: transaction.membershipPeriod
                      ? `${formatDate(transaction.membershipPeriod.start)} to ${formatDate(transaction.membershipPeriod.end)}`
                      : null,
                  },
                  {
                    label: "Replaced by",
                    value: transaction.supersededBy ? (
                      <Link href={`/admin/payments?tx=${transaction.supersededBy}` as Route} className="hover:underline">
                        Newer checkout
                      </Link>
                    ) : null,
                  },
                  {
                    label: "Amount before tax",
                    value: transaction.breakdown ? <Money amount={transaction.breakdown.subtotal} /> : null,
                  },
                  {
                    label: transaction.breakdown?.taxLabel ?? "Tax",
                    value: transaction.breakdown ? <Money amount={transaction.breakdown.tax} /> : null,
                  },
                  { label: "Razorpay order", value: transaction.razorpayOrderId },
                  { label: "Razorpay payment", value: transaction.razorpayPaymentId },
                  { label: "Razorpay refund", value: transaction.razorpayRefundId },
                  { label: "Failure reason", value: transaction.failureReason },
                  { label: "Notes", value: transaction.notes },
                  {
                    label: "Invoice",
                    value: transaction.invoice ? (
                      <Link href={`/invoices/${transaction.invoice.id}` as Route} className="inline-flex items-center gap-1 hover:underline">
                        <ReceiptIcon className="size-3.5" aria-hidden />
                        {transaction.invoice.number}
                      </Link>
                    ) : null,
                    hint: transaction.invoice?.status === "VOID" ? "Void" : undefined,
                  },
                  {
                    label: "Refund of",
                    value: transaction.refundOf ? (
                      <Link href={`/admin/payments?tx=${transaction.refundOf}` as Route} className="hover:underline">
                        Original payment
                      </Link>
                    ) : null,
                  },
                ]}
              />
              {transaction.refunds.length > 0 ? (
                <div className="space-y-2">
                  <h3 className="type-label text-foreground">Refunds</h3>
                  <ul className="divide-y rounded-md border">
                    {transaction.refunds.map((refund) => (
                      <li key={refund.id} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
                        <span className="text-muted-foreground">{formatDateTime(refund.createdAt)}</span>
                        <Money amount={refund.amount} />
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
              {transaction.refundable && canRefund ? (
                <ReasonDialog
                  trigger={
                    <Button variant="outline" className="w-full text-destructive">
                      <Undo2Icon data-icon="inline-start" aria-hidden />
                      Refund this payment
                    </Button>
                  }
                  title="Refund the full payment?"
                  description={
                    transaction.kind === "SUBSCRIPTION_PAYMENT"
                      ? "Razorpay returns the money to the original payment method and the invoice is voided. The period this payment bought is removed from the membership: if that period is running now, access ends at once unless later paid or complimentary time remains."
                      : "Razorpay returns the money to the original payment method and the invoice is voided. The milestone is unpaid again."
                  }
                  confirmLabel="Refund payment"
                  destructive
                  minLength={3}
                  maxLength={500}
                  schema={refundTransactionSchema}
                  buildInput={(reason) => ({ transactionId: transaction.id, reason })}
                  action={refundPaymentAction}
                />
              ) : null}
            </div>
          </>
        ) : null}
      </SheetContent>
    </Sheet>
  );
}
