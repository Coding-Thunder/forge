"use client";

import { useEffect, useState, useTransition } from "react";
import type { Route } from "next";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { RefreshCwIcon } from "lucide-react";
import { handleActionResult } from "@/components/forms/action-feedback";
import { useViewer } from "@/components/layout/viewer-provider";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { recheckMembershipPaymentAction } from "@/server/actions/billing";
import type { ReconcileOutcome } from "@/server/services/payments/reconciliation";

export const STATUS_REFRESH_INTERVAL_MS = 3_000;
export const STATUS_REFRESH_LIMIT_MS = 120_000;

export interface CheckoutStatusRefresherProps {
  /** The checkout (FORGE transaction) this page shows. */
  transactionId: string;
  /** Where to ask for help when confirmation takes long. */
  supportHref: Route;
  intervalMs?: number;
  limitMs?: number;
}

const RECHECK_MESSAGES: Partial<Record<ReconcileOutcome, string>> = {
  FULFILLED: "Razorpay confirmed your payment.",
  ALREADY_FULFILLED: "Your payment is confirmed.",
  PENDING: "Razorpay is still confirming the payment.",
  NO_PAYMENT: "Razorpay has no payment for this checkout yet.",
};

/**
 * Re-renders the status page from the server every 3 seconds for up to 2
 * minutes while a payment is being confirmed (the webhook updates FORGE's
 * records), then offers "Check again", which asks Razorpay about this
 * checkout directly (rate-limited), and a support link. The page itself
 * decides what the payment's state is.
 */
export function CheckoutStatusRefresher({
  transactionId,
  supportHref,
  intervalMs = STATUS_REFRESH_INTERVAL_MS,
  limitMs = STATUS_REFRESH_LIMIT_MS,
}: CheckoutStatusRefresherProps) {
  const router = useRouter();
  const { readOnly } = useViewer();
  const [isPending, startTransition] = useTransition();
  const maxTicks = Math.max(1, Math.ceil(limitMs / intervalMs));
  const [ticks, setTicks] = useState(0);
  const polling = ticks < maxTicks;

  useEffect(() => {
    if (!polling) return;
    const timer = window.setInterval(() => {
      setTicks((count) => count + 1);
      router.refresh();
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [polling, intervalMs, router]);

  if (polling) {
    return (
      <p role="status" aria-live="polite" className="flex items-center gap-2 type-caption text-muted-foreground">
        <Spinner aria-hidden />
        Checking for the confirmation every few seconds. You can keep this page open.
      </p>
    );
  }

  return (
    <div role="status" aria-live="polite" className="flex flex-col gap-3">
      <p className="text-muted-foreground">
        Razorpay has not confirmed the payment yet. Banks sometimes take a few minutes. Your membership starts as soon as it is
        confirmed, and you do not need to pay again.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          disabled={readOnly || isPending}
          onClick={() =>
            startTransition(async () => {
              const result = await recheckMembershipPaymentAction({ transactionId });
              if (!handleActionResult(result, { success: (data) => RECHECK_MESSAGES[data.outcome] ?? "Checked with Razorpay." })) return;
              setTicks(0);
              router.refresh();
            })
          }
        >
          {isPending ? <Spinner data-icon="inline-start" aria-hidden /> : <RefreshCwIcon data-icon="inline-start" aria-hidden />}
          Check again
        </Button>
        <Button asChild variant="outline">
          <Link href={supportHref}>Contact support</Link>
        </Button>
      </div>
    </div>
  );
}
