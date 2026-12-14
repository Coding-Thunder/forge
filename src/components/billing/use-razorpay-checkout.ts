"use client";

import { useCallback, useRef, useState } from "react";
import type { ActionResultLike } from "@/lib/forms";
import type { CheckoutInspectionDTO, CheckoutOrderDTO } from "@/server/services/billing/types";

/**
 * Razorpay Standard Checkout in the browser (docs/ARCHITECTURE.md §21), shared
 * by CheckoutButton (memberships) and MilestonePayButton.
 *
 * 1. A server action creates the order; the amount is the server's.
 * 2. The Checkout script is loaded once from the server-provided URL.
 * 3. `handler` sends the ids and signature to a server action that verifies
 *    and fulfils on the server. The browser never decides that a payment
 *    succeeded. When that check fails for a reason that does not prove the
 *    payment failed (a network or server error, an expired session), the
 *    flow continues as "being confirmed" instead of offering a new checkout,
 *    so nobody pays twice; the webhook confirms the payment.
 * 4. `payment.failed` reports the failure (Razorpay keeps its window open
 *    so the customer can retry); closing the window asks the server what
 *    happened to the order: paid, still being confirmed, or not paid.
 */

interface RazorpaySuccess {
  razorpay_payment_id: string;
  razorpay_order_id: string;
  razorpay_signature: string;
}

interface RazorpayFailure {
  error?: { code?: string; description?: string; reason?: string; metadata?: { order_id?: string; payment_id?: string } };
}

interface RazorpayOptions {
  key: string;
  amount: number;
  currency: string;
  name: string;
  description: string;
  order_id: string;
  prefill: { name: string; email: string };
  notes: Record<string, string>;
  handler: (response: RazorpaySuccess) => void;
  modal: { ondismiss: () => void; escape: boolean; confirm_close: boolean };
}

interface RazorpayInstance {
  open: () => void;
  on: (event: "payment.failed", callback: (response: RazorpayFailure) => void) => void;
}

type RazorpayConstructor = new (options: RazorpayOptions) => RazorpayInstance;

function razorpayConstructor(): RazorpayConstructor | null {
  const candidate = (window as Window & { Razorpay?: unknown }).Razorpay;
  return typeof candidate === "function" ? (candidate as RazorpayConstructor) : null;
}

const scriptLoads = new Map<string, Promise<void>>();

/** Loads the Checkout script once per URL. */
function loadCheckoutScript(src: string): Promise<void> {
  const existing = scriptLoads.get(src);
  if (existing) return existing;
  const loading = new Promise<void>((resolve, reject) => {
    if (razorpayConstructor()) {
      resolve();
      return;
    }
    const script = document.createElement("script");
    script.src = src;
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => {
      scriptLoads.delete(src);
      script.remove();
      reject(new Error("checkout_script_unavailable"));
    };
    document.head.appendChild(script);
  });
  scriptLoads.set(src, loading);
  return loading;
}

export type CheckoutPhase = "idle" | "creating" | "open" | "verifying" | "checking";

/** Screen-reader status text for each phase. */
export const CHECKOUT_PHASE_STATUS: Record<CheckoutPhase, string> = {
  idle: "",
  creating: "Preparing your checkout",
  open: "Razorpay Checkout is open",
  verifying: "Confirming your payment with Razorpay",
  checking: "Checking whether a payment was made",
};

export interface VerifiedCheckout {
  status: "SUCCESS" | "PENDING";
  transactionId: string;
}

export interface RazorpayCheckoutConfig {
  createOrder: () => Promise<ActionResultLike<CheckoutOrderDTO>>;
  verify: (input: { orderId: string; paymentId: string; signature: string }) => Promise<ActionResultLike<VerifiedCheckout>>;
  reportFailure: (input: { orderId: string; reason: string }) => Promise<ActionResultLike<unknown>>;
  inspect: (input: { orderId: string }) => Promise<ActionResultLike<CheckoutInspectionDTO>>;
  onSuccess: (order: CheckoutOrderDTO, transactionId: string) => void;
  onPending: (order: CheckoutOrderDTO, transactionId: string) => void;
}

export interface RazorpayCheckoutState {
  start: () => void;
  phase: CheckoutPhase;
  busy: boolean;
  /** An inline error, shown with a "Try again" button. */
  error: string | null;
  /** A neutral note, e.g. after the window was closed without paying. */
  notice: string | null;
}

const NOT_CHARGED = "Checkout closed. You have not been charged.";
const SCRIPT_UNAVAILABLE = "Razorpay Checkout could not be loaded. Check your connection and try again.";
const UNEXPECTED = "Something went wrong while talking to the server. Check your connection and try again.";

/**
 * Verification answers that settle the payment as not accepted (the server
 * checked it and refused). Any other failure after Razorpay's success
 * callback (network, server, session) leaves the payment to be confirmed.
 */
const VERIFICATION_REFUSED = new Set(["PAYMENT_VERIFICATION_FAILED", "NOT_FOUND", "VALIDATION"]);

export function useRazorpayCheckout(config: RazorpayCheckoutConfig): RazorpayCheckoutState {
  const [phase, setPhase] = useState<CheckoutPhase>("idle");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const activeRef = useRef(false);

  const finish = useCallback((next: { error?: string | null; notice?: string | null } = {}) => {
    activeRef.current = false;
    setPhase("idle");
    setError(next.error ?? null);
    setNotice(next.notice ?? null);
  }, []);

  const start = useCallback(() => {
    if (activeRef.current) return;
    activeRef.current = true;
    setError(null);
    setNotice(null);
    setPhase("creating");

    void (async () => {
      const created = await config.createOrder();
      if (!created.ok) {
        finish({ error: created.error.message });
        return;
      }
      const order = created.data;
      try {
        await loadCheckoutScript(order.checkoutUrl);
      } catch {
        finish({ error: SCRIPT_UNAVAILABLE });
        return;
      }
      const Razorpay = razorpayConstructor();
      if (!Razorpay) {
        finish({ error: SCRIPT_UNAVAILABLE });
        return;
      }

      let settled = false;
      let failureMessage: string | null = null;

      /** The checkout is over: back to idle, then hand over to the page. */
      const succeed = (transactionId: string) => {
        finish();
        config.onSuccess(order, transactionId);
      };
      const awaitPayment = (transactionId: string) => {
        finish();
        config.onPending(order, transactionId);
      };
      /** Razorpay reported a payment the server could not check yet: wait for its confirmation. */
      const awaitConfirmation = () => awaitPayment(order.transactionId);

      const handler = (response: RazorpaySuccess) => {
        settled = true;
        setError(null);
        setNotice(null);
        setPhase("verifying");
        void (async () => {
          const verified = await config.verify({
            orderId: response.razorpay_order_id,
            paymentId: response.razorpay_payment_id,
            signature: response.razorpay_signature,
          });
          if (!verified.ok) {
            if (VERIFICATION_REFUSED.has(verified.error.code)) finish({ error: verified.error.message });
            else awaitConfirmation();
            return;
          }
          if (verified.data.status === "SUCCESS") succeed(verified.data.transactionId);
          else awaitPayment(verified.data.transactionId);
        })().catch(awaitConfirmation);
      };

      const ondismiss = () => {
        if (settled) return;
        settled = true;
        setPhase("checking");
        void (async () => {
          const inspected = await config.inspect({ orderId: order.orderId });
          if (!inspected.ok) {
            finish({ error: failureMessage ?? inspected.error.message });
            return;
          }
          if (inspected.data.outcome === "PAID") {
            succeed(inspected.data.transactionId);
            return;
          }
          if (inspected.data.outcome === "PENDING") {
            awaitPayment(inspected.data.transactionId);
            return;
          }
          finish(failureMessage ? { error: failureMessage } : { notice: NOT_CHARGED });
        })().catch(() => finish({ error: failureMessage ?? UNEXPECTED }));
      };

      const checkout = new Razorpay({
        key: order.keyId,
        amount: order.amount,
        currency: order.currency,
        name: order.name,
        description: order.description,
        order_id: order.orderId,
        prefill: order.prefill,
        notes: { transactionId: order.transactionId },
        handler,
        modal: { ondismiss, escape: true, confirm_close: false },
      });
      checkout.on("payment.failed", (response) => {
        const reason = response.error?.description?.trim() || "The payment did not go through.";
        failureMessage = `${reason} You can try again.`;
        setError(failureMessage);
        config.reportFailure({ orderId: order.orderId, reason }).catch(() => undefined);
      });
      setPhase("open");
      checkout.open();
    })().catch(() => finish({ error: UNEXPECTED }));
  }, [config, finish]);

  return { start, phase, busy: phase !== "idle", error, notice };
}
