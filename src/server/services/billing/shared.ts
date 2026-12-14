import "server-only";
import type { ClientSession, Types } from "mongoose";
import type { Route } from "next";
import { razorpayConfig, razorpayState, type RazorpayConfig, type RazorpayState } from "@/lib/env";
import type { PaymentEnvironment, Role } from "@/lib/domain/enums";
import type { Actor } from "@/server/auth/viewer";
import { asRoute } from "@/server/auth/redirects";
import { DemoRestrictedError, ForbiddenError, PaymentsNotConfiguredError } from "@/server/errors";
import { TransactionModel } from "@/server/models/transaction";
import type { CheckoutAvailabilityDTO } from "./types";

/** Helpers shared by the billing and payment services (F7). */

export type PaidEnvironment = Extract<PaymentEnvironment, "TEST" | "LIVE">;

export const NOT_CONFIGURED_MESSAGE = "Payments are not configured yet.";
export const CHECKOUT_CLOSED_MESSAGE = "Checkout is not open yet.";

/** The plain-language reason new checkouts cannot start, or null when they can. */
export function checkoutUnavailableMessage(state: RazorpayState): string | null {
  if (state === "ready") return null;
  if (state === "checkout-closed") return CHECKOUT_CLOSED_MESSAGE;
  return NOT_CONFIGURED_MESSAGE;
}

export function checkoutAvailability(): CheckoutAvailabilityDTO {
  const state = razorpayState();
  const open = razorpayConfig()?.checkoutOpen === true;
  return { state, open, message: open ? null : (checkoutUnavailableMessage(state) ?? NOT_CONFIGURED_MESSAGE) };
}

export function environmentOf(config: RazorpayConfig): PaidEnvironment {
  return config.mode === "live" ? "LIVE" : "TEST";
}

/** Configuration for creating NEW orders; refuses with the reason when checkout is closed. */
export function requireOpenCheckout(): RazorpayConfig {
  const config = razorpayConfig();
  if (!config || !config.checkoutOpen) {
    throw new PaymentsNotConfiguredError(checkoutUnavailableMessage(razorpayState()) ?? NOT_CONFIGURED_MESSAGE);
  }
  return config;
}

/** Configuration for verifying payments, webhooks and refunds (does not depend on checkout being open). */
export function requireRazorpay(): RazorpayConfig {
  const config = razorpayConfig();
  if (!config) throw new PaymentsNotConfiguredError(NOT_CONFIGURED_MESSAGE);
  return config;
}

/** CLIENT and FREELANCER accounts are the ones that pay for a membership. */
export function isMemberRole(role: Role | null | undefined): role is "CLIENT" | "FREELANCER" {
  return role === "CLIENT" || role === "FREELANCER";
}

/** Membership payments are for real CLIENT and FREELANCER accounts only. */
export function assertCanBuyMembership(actor: Actor): void {
  if (!isMemberRole(actor.role)) throw new ForbiddenError("Only client and freelancer accounts need a membership.");
  if (actor.isDemo) {
    throw new DemoRestrictedError("This is a demo account in FORGE's simulated marketplace, so it can't make payments.");
  }
}

/** Where a member manages billing: the freelancer subscription page or the client payments page. */
export function billingPathFor(role: Role | null | undefined): Route {
  return asRoute(role === "CLIENT" ? "/client/payments" : "/dashboard/subscription");
}

/**
 * Introductory monthly payments an account has used in `environment`
 * (captured or later refunded, so a refund does not reset the offer).
 */
export async function countIntroPaymentsUsed(
  userId: Types.ObjectId | string,
  environment: PaymentEnvironment,
  session: ClientSession | null = null,
): Promise<number> {
  return TransactionModel.countDocuments({
    user: userId,
    kind: "SUBSCRIPTION_PAYMENT",
    environment,
    isDemo: false,
    status: { $in: ["CAPTURED", "REFUNDED"] },
    "membership.introApplied": true,
  }).session(session);
}

/** A short, single-line reason from a provider or browser message (never empty). */
export function cleanFailureReason(reason: string | null | undefined, fallback = "The payment did not go through."): string {
  const text = (reason ?? "").replace(/\s+/g, " ").trim();
  return (text || fallback).slice(0, 300);
}
