// What: membership checkout through the real UI and the Razorpay simulator's Checkout modal: choose a plan, open Checkout, pick an outcome (pay, fail, invalid signature, leave pending, close), and the resulting app state.
// Inputs: a Playwright page on the wizard's membership step or /membership, the simulator client and the payer's email (Checkout's prefill.email scopes simulator settings).
// Outputs: the browser ends where the app sends it after the outcome; helpers return the simulator payment and the app's transaction id where known.
import { expect, type Locator, type Page } from "@playwright/test";
import type { E2EDatabase } from "../db";
import type { PaymentEntity, SimulatorClient } from "../sim-client";

export type Plan = "MONTHLY" | "ANNUAL";
export type CheckoutOutcome = "Pay successfully" | "Fail payment" | "Pay with invalid signature" | "Leave payment pending" | "Close";

export const checkoutUi = {
  /** The simulator's Checkout modal (inside an open shadow root; role locators reach it). */
  dialog: (page: Page) => page.getByRole("dialog", { name: "Razorpay test checkout (simulator)" }),
  billingPeriods: (page: Page) => page.getByRole("group", { name: "Billing period" }),
  chooseButton: (page: Page, plan: Plan) => page.getByRole("button", { name: plan === "MONTHLY" ? "Choose monthly" : "Choose annual" }),
  /** "Pay ₹79 with Razorpay" (the amount follows the chosen plan). */
  payButton: (page: Page) => page.getByRole("button", { name: /^Pay ₹[\d,.]+ with Razorpay$/ }),
  tryAgainButton: (page: Page) => page.getByRole("button", { name: "Try again" }),
  /** The plan card (the billing-period group's child that holds the plan's heading). */
  planCard: (page: Page, plan: Plan) =>
    checkoutUi
      .billingPeriods(page)
      .locator(":scope > div")
      .filter({ has: page.getByRole("heading", { name: plan === "MONTHLY" ? "Monthly" : "Annual", exact: true }) }),
} as const;

/** Selects a billing period and returns the pay button (its label carries the amount to be charged). */
export async function choosePlan(page: Page, plan: Plan): Promise<Locator> {
  const choose = checkoutUi.chooseButton(page, plan);
  await choose.click();
  await expect(choose).toHaveAttribute("aria-pressed", "true");
  return checkoutUi.payButton(page);
}

/** Clicks the pay button and waits for the simulator's Checkout modal (which shows the order's amount). */
export async function openCheckout(page: Page, plan: Plan, expectedAmount?: string): Promise<Locator> {
  const pay = await choosePlan(page, plan);
  if (expectedAmount) await expect(pay).toHaveText(`Pay ${expectedAmount} with Razorpay`);
  await expect(pay).toBeEnabled();
  await pay.click();
  const dialog = checkoutUi.dialog(page);
  await expect(dialog).toBeVisible();
  if (expectedAmount) await expect(dialog).toContainText(`${expectedAmount}.00`);
  return dialog;
}

/** Clicks an outcome button in the open Checkout modal. */
export async function chooseCheckoutOutcome(page: Page, outcome: CheckoutOutcome): Promise<void> {
  const dialog = checkoutUi.dialog(page);
  await dialog.getByRole("button", { name: outcome, exact: true }).click();
}

/**
 * Pays for `plan` with "Pay successfully" and waits until the app has
 * verified the payment on the server and moved on (it navigates to `next`).
 */
export async function payForMembership(page: Page, plan: Plan = "MONTHLY", options: { expectedAmount?: string } = {}): Promise<void> {
  const before = page.url();
  await openCheckout(page, plan, options.expectedAmount);
  await chooseCheckoutOutcome(page, "Pay successfully");
  await expect(checkoutUi.dialog(page)).toBeHidden();
  await page.waitForURL((url) => url.href !== before);
}

/** The newest simulator payment of the payer (waits until Checkout created it). */
export function latestSimPayment(sim: SimulatorClient, email: string, predicate: (payment: PaymentEntity) => boolean = () => true): Promise<PaymentEntity> {
  return sim.waitFor(async () => (await sim.paymentsFor(email)).find(predicate) ?? null, { message: `a simulator payment for ${email}` });
}

/** Waits for the user's newest SUBSCRIPTION_PAYMENT transaction to reach `status` in forge_e2e. */
export async function waitForTransactionStatus(db: E2EDatabase, userId: string, status: string): Promise<string> {
  const tx = await db.waitFor(
    async () => {
      const latest = await db.latestTransaction(userId, "SUBSCRIPTION_PAYMENT");
      return latest?.status === status ? latest : null;
    },
    { message: `the latest membership transaction of ${userId} to be ${status}`, timeoutMs: 15_000 },
  );
  return tx._id.toHexString();
}

/** "₹99", "₹1,500", "₹66.58": an amount in paise as the app shows it (Indian digit grouping, paise only when not whole). */
export function rupees(paise: number): string {
  const whole = paise % 100 === 0;
  return `₹${(paise / 100).toLocaleString("en-IN", { minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: whole ? 0 : 2 })}`;
}

/** Membership prices from forge_e2e's platform settings (paise). */
export interface MembershipPricing {
  monthly: number;
  introMonthly: number;
  introPeriods: number;
  annual: number;
}

export async function membershipPricing(db: E2EDatabase): Promise<MembershipPricing> {
  const settings = await db.platformSettings();
  const pricing: unknown = settings?.pricing;
  if (typeof pricing !== "object" || pricing === null) throw new Error("membershipPricing: platformSettings.pricing is missing");
  const { monthly, introMonthly, introPeriods, annual } = pricing as Record<string, unknown>;
  if (typeof monthly !== "number" || typeof introMonthly !== "number" || typeof introPeriods !== "number" || typeof annual !== "number") {
    throw new Error(`membershipPricing: unexpected pricing ${JSON.stringify(pricing)}`);
  }
  return { monthly, introMonthly, introPeriods, annual };
}
