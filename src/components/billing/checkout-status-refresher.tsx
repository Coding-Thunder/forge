"use client";

import { useEffect, useState } from "react";
import type { Route } from "next";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { RefreshCwIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";

export const STATUS_REFRESH_INTERVAL_MS = 3_000;
export const STATUS_REFRESH_LIMIT_MS = 120_000;

export interface CheckoutStatusRefresherProps {
  /** Where to ask for help when confirmation takes long. */
  supportHref: Route;
  intervalMs?: number;
  limitMs?: number;
}

/**
 * Re-renders the status page from the server every 3 seconds for up to 2
 * minutes while a payment is being confirmed, then offers "Check again" and a
 * support link. The page itself decides what the payment's state is.
 */
export function CheckoutStatusRefresher({
  supportHref,
  intervalMs = STATUS_REFRESH_INTERVAL_MS,
  limitMs = STATUS_REFRESH_LIMIT_MS,
}: CheckoutStatusRefresherProps) {
  const router = useRouter();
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
        Checking with Razorpay every few seconds. You can keep this page open.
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
          onClick={() => {
            setTicks(0);
            router.refresh();
          }}
        >
          <RefreshCwIcon data-icon="inline-start" aria-hidden />
          Check again
        </Button>
        <Button asChild variant="outline">
          <Link href={supportHref}>Contact support</Link>
        </Button>
      </div>
    </div>
  );
}
