"use client";

import type { Route } from "next";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ReceiptIcon, Undo2Icon } from "lucide-react";
import { ReasonDialog } from "@/components/admin/reason-dialog";
import { DemoBadge } from "@/components/shared/demo-badge";
import { KeyValueList } from "@/components/shared/key-value-list";
import { Money } from "@/components/shared/money";
import { StatusBadge } from "@/components/shared/status-badge";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import {
  PAYMENT_PROVIDER_LABELS,
  SUBSCRIPTION_PLAN_LABELS,
  TRANSACTION_KIND_LABELS,
} from "@/lib/domain/enums";
import { formatDateTime } from "@/lib/format";
import { refundTransactionSchema } from "@/lib/validation/payments";
import { refundPaymentAction } from "@/server/actions/admin/payments";
import type { AdminTransactionDetailDTO } from "@/server/services/admin/payments";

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
                      ? "Razorpay returns the money to the original payment method, the invoice is voided and the membership it paid for ends now."
                      : "Razorpay returns the money to the original payment method and the invoice is voided."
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
