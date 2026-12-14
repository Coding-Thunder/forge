"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { CreditCardIcon, RotateCcwIcon } from "lucide-react";
import { toast } from "sonner";
import { payButtonLabel } from "@/components/billing/copy";
import { CHECKOUT_PHASE_STATUS, useRazorpayCheckout } from "@/components/billing/use-razorpay-checkout";
import { useViewer } from "@/components/layout/viewer-provider";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";
import {
  createMilestonePaymentOrderAction,
  inspectMilestoneCheckoutAction,
  reportMilestoneCheckoutFailureAction,
  verifyMilestonePaymentAction,
} from "@/server/actions/payments";

export interface MilestonePayButtonProps {
  milestoneId: string;
  /** Paise, for the label; the server charges the milestone's own amount. */
  amount: number;
  disabled?: boolean;
  className?: string;
}

/**
 * Pays an approved milestone of a RAZORPAY-mode contract through FORGE
 * (docs/ARCHITECTURE.md §21, §22): the same server-verified Checkout flow as
 * the membership. Disabled in support view.
 */
export function MilestonePayButton({ milestoneId, amount, disabled = false, className }: MilestonePayButtonProps) {
  const router = useRouter();
  const { readOnly } = useViewer();
  const [refreshing, startRefresh] = useTransition();
  const checkout = useRazorpayCheckout({
    createOrder: () => createMilestonePaymentOrderAction({ milestoneId }),
    verify: async (input) => {
      const result = await verifyMilestonePaymentAction(input);
      return result.ok
        ? { ok: true, data: { status: result.data.status === "PAID" ? "SUCCESS" : "PENDING", transactionId: result.data.transactionId } }
        : result;
    },
    reportFailure: (input) => reportMilestoneCheckoutFailureAction(input),
    inspect: (input) => inspectMilestoneCheckoutAction(input),
    onSuccess: () => {
      toast.success("Milestone paid. The freelancer has been notified.");
      startRefresh(() => router.refresh());
    },
    onPending: () => {
      toast.info("Razorpay is confirming the payment. This can take a few minutes, and you do not need to pay again.");
      startRefresh(() => router.refresh());
    },
  });
  const blocked = disabled || readOnly;
  // Busy until the refreshed page arrives, which shows the milestone as paid or being confirmed.
  const busy = checkout.busy || refreshing;

  return (
    <div className={cn("flex flex-col items-start gap-2", className)}>
      <Button
        type="button"
        size="sm"
        onClick={checkout.start}
        disabled={blocked || busy}
        aria-busy={busy || undefined}
      >
        {busy ? <Spinner data-icon="inline-start" aria-hidden /> : <CreditCardIcon data-icon="inline-start" aria-hidden />}
        {payButtonLabel(amount)}
      </Button>
      <p role="status" aria-live="polite" className="sr-only">
        {CHECKOUT_PHASE_STATUS[checkout.phase]}
      </p>
      {checkout.error ? (
        <Alert variant="destructive" role="alert">
          <AlertDescription className="flex flex-col gap-2">
            <span>{checkout.error}</span>
            <Button type="button" variant="outline" size="sm" onClick={checkout.start} disabled={blocked || busy}>
              <RotateCcwIcon data-icon="inline-start" aria-hidden />
              Try again
            </Button>
          </AlertDescription>
        </Alert>
      ) : null}
      {checkout.notice ? <p className="type-caption text-muted-foreground">{checkout.notice}</p> : null}
    </div>
  );
}
