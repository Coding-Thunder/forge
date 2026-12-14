"use client";

import { useTransition } from "react";
import type { Route } from "next";
import { useRouter } from "next/navigation";
import { CreditCardIcon, RotateCcwIcon } from "lucide-react";
import { toast } from "sonner";
import { checkoutStatusHref } from "@/components/billing/copy";
import { CHECKOUT_PHASE_STATUS, useRazorpayCheckout } from "@/components/billing/use-razorpay-checkout";
import { useViewer } from "@/components/layout/viewer-provider";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import type { SubscriptionPlan } from "@/lib/domain/enums";
import { cn } from "@/lib/utils";
import {
  createMembershipOrderAction,
  inspectMembershipCheckoutAction,
  reportCheckoutFailureAction,
  verifyMembershipPaymentAction,
} from "@/server/actions/billing";

export interface CheckoutButtonProps {
  plan: SubscriptionPlan;
  /** Where to go once the membership is active. */
  next: Route;
  /** Accessible name and text, e.g. "Pay ₹79 with Razorpay". */
  label?: string;
  disabled?: boolean;
  className?: string;
}

/**
 * Membership checkout (docs/ARCHITECTURE.md §21, §22): creates the order on
 * the server, opens Razorpay Checkout from the configured URL, verifies the
 * payment on the server, then navigates to `next` (or to the status page
 * while Razorpay confirms the payment). Disabled in support view.
 */
export function CheckoutButton({ plan, next, label = "Continue to payment", disabled = false, className }: CheckoutButtonProps) {
  const router = useRouter();
  const { readOnly } = useViewer();
  const [navigating, startNavigation] = useTransition();
  const checkout = useRazorpayCheckout({
    createOrder: () => createMembershipOrderAction({ plan }),
    verify: async (input) => {
      const result = await verifyMembershipPaymentAction(input);
      return result.ok
        ? { ok: true, data: { status: result.data.status === "ACTIVE" ? "SUCCESS" : "PENDING", transactionId: result.data.transactionId } }
        : result;
    },
    reportFailure: (input) => reportCheckoutFailureAction(input),
    inspect: (input) => inspectMembershipCheckoutAction(input),
    onSuccess: () => {
      toast.success("Your FORGE membership is active");
      startNavigation(() => {
        router.push(next);
        router.refresh();
      });
    },
    onPending: (_order, transactionId) => {
      startNavigation(() => router.push(checkoutStatusHref(transactionId, next)));
    },
  });
  const blocked = disabled || readOnly;
  // The button stays busy until the next page has loaded, so a second checkout cannot start meanwhile.
  const busy = checkout.busy || navigating;

  return (
    <div className={cn("flex flex-col gap-2", className)}>
      <Button
        type="button"
        size="lg"
        onClick={checkout.start}
        disabled={blocked || busy}
        aria-busy={busy || undefined}
        className="w-full sm:w-auto"
      >
        {busy ? <Spinner data-icon="inline-start" aria-hidden /> : <CreditCardIcon data-icon="inline-start" aria-hidden />}
        {label}
      </Button>
      <p role="status" aria-live="polite" className="sr-only">
        {CHECKOUT_PHASE_STATUS[checkout.phase]}
      </p>
      {readOnly ? <p className="type-caption text-muted-foreground">Read-only in support view</p> : null}
      {checkout.error ? (
        <Alert variant="destructive" role="alert">
          <AlertDescription className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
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
