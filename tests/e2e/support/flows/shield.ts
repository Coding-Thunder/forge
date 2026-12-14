// What: Payment Shield states through the real UI and the Razorpay simulator: accounts that never paid (none, pending, failed, invalid signature) and members whose access ended (expired, cancelled after the period end, refunded, and a renewal left pending, failed or forged after expiry), plus the billing-page and cron helpers the specs share.
// Inputs: a Playwright page (signed in by the flow), forge_e2e, the simulator client, a new TestAccount and the state to create.
// Outputs: the account in that state with its user id; whether it finished setup (decides where member-only pages send it: the wizard's membership step or /membership?next=).
import { expect, type APIRequestContext, type Page } from "@playwright/test";
import type { TestAccount } from "../accounts";
import { E2E_CRON_SECRET } from "../constants";
import type { E2EDatabase } from "../db";
import type { SimulatorClient } from "../sim-client";
import { createMember } from "./member";
import { memberRole, newAccountAtMembershipStep, type MemberRole } from "./onboarding";
import { checkoutUi, chooseCheckoutOutcome, latestSimPayment, openCheckout, waitForTransactionStatus } from "./payments";
import { confirmDialog } from "./ui";

/** Accounts that never had a membership: setup stops at the wizard's membership step. */
export const NEVER_PAID_STATES = ["none", "pending", "failed", "invalid signature"] as const;
/** Accounts that finished setup and paid once, whose access has ended. */
export const LAPSED_STATES = [
  "expired",
  "cancelled after the period end",
  "refunded",
  "renewal pending after expiry",
  "renewal failed after expiry",
  "renewal with an invalid signature after expiry",
] as const;

export type NeverPaidState = (typeof NEVER_PAID_STATES)[number];
export type LapsedState = (typeof LAPSED_STATES)[number];
export type UnpaidState = NeverPaidState | LapsedState;

export interface UnpaidAccount {
  account: TestAccount;
  role: MemberRole;
  userId: string;
  state: UnpaidState;
  /** Finished the setup wizard (paid once): member-only pages send it to /membership?next=; otherwise to /onboarding. */
  setupComplete: boolean;
}

export function isNeverPaid(state: UnpaidState): state is NeverPaidState {
  return (NEVER_PAID_STATES as readonly string[]).includes(state);
}

/** The role's billing page (membership, payments and invoices). */
export function billingPath(role: MemberRole): "/dashboard/subscription" | "/client/payments" {
  return role === "FREELANCER" ? "/dashboard/subscription" : "/client/payments";
}

/** Checkout → "Leave payment pending": the app sends the browser to the status page, which waits for Razorpay. */
export async function leaveCheckoutPending(page: Page): Promise<void> {
  await openCheckout(page, "MONTHLY");
  await chooseCheckoutOutcome(page, "Leave payment pending");
  await page.waitForURL(/\/membership\/status\?tx=[a-f0-9]{24}/);
  await expect(page.getByText("Waiting for Razorpay to confirm your payment")).toBeVisible();
}

/** Checkout → "Fail payment" (Razorpay keeps the window open), then "Close": the reason and "Try again" show. */
export async function failCheckout(page: Page, sim: SimulatorClient, email: string): Promise<void> {
  await openCheckout(page, "MONTHLY");
  await chooseCheckoutOutcome(page, "Fail payment");
  await sim.waitForEvents({ email, event: "payment.failed" });
  await chooseCheckoutOutcome(page, "Close");
  await expect(checkoutUi.dialog(page)).toBeHidden();
  await expect(page.getByRole("alert").filter({ hasText: "You can try again.", has: page.getByRole("button", { name: "Try again" }) })).toBeVisible();
}

/** Checkout → "Pay with invalid signature": the server refuses the forged success. */
export async function payWithInvalidSignature(page: Page): Promise<void> {
  await openCheckout(page, "MONTHLY");
  await chooseCheckoutOutcome(page, "Pay with invalid signature");
  await expect(checkoutUi.dialog(page)).toBeHidden();
  await expect(page.getByRole("alert").filter({ hasText: "We could not verify this payment, so nothing was activated." })).toBeVisible();
}

/** Billing page → "Cancel membership" → confirm. Access continues until the period end. */
export async function cancelMembership(page: Page, role: MemberRole): Promise<void> {
  await page.goto(billingPath(role));
  await page.getByRole("button", { name: "Cancel membership" }).click();
  await confirmDialog(page, "Cancel your membership?", "Cancel membership");
  await expect(page.getByText("Your membership is cancelled", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Keep my membership" })).toBeVisible();
}

/** Refunds the member's captured payment in Razorpay; the refund.processed webhook ends the membership. */
export async function refundMembership(sim: SimulatorClient, db: E2EDatabase, email: string, userId: string): Promise<void> {
  const payment = await latestSimPayment(sim, email, (item) => item.status === "captured");
  await sim.refundPayment(payment.id);
  const [delivery] = await sim.waitForDeliveries({ paymentId: payment.id, event: "refund.processed" });
  expect(delivery?.status, "the app accepted the refund webhook").toBe(200);
  await waitForTransactionStatus(db, userId, "REFUNDED");
}

/** Calls the maintenance cron with the fixture CRON_SECRET (expiry, reminders, stale checkouts). */
export async function runMaintenanceCron(request: APIRequestContext): Promise<Record<string, unknown>> {
  const response = await request.post("/api/cron/maintenance", { headers: { Authorization: `Bearer ${E2E_CRON_SECRET}` } });
  expect(response.status(), await response.text()).toBe(200);
  return (await response.json()) as Record<string, unknown>;
}

async function userIdOf(db: E2EDatabase, email: string): Promise<string> {
  const user = await db.findUserByEmail(email);
  if (!user) throw new Error(`No user ${email}`);
  return user._id.toHexString();
}

/**
 * Creates `account` in `state` through the UI: never-paid accounts stop at
 * the wizard's membership step; lapsed accounts become members first, then
 * lose access (period moved into the past in forge_e2e, cancellation in the
 * UI, a Razorpay refund, or a renewal checkout that never completes).
 */
export async function createUnpaidAccount(page: Page, db: E2EDatabase, sim: SimulatorClient, account: TestAccount, state: UnpaidState): Promise<UnpaidAccount> {
  const role = memberRole(account);
  if (isNeverPaid(state)) {
    await newAccountAtMembershipStep(page, db, account);
    const userId = await userIdOf(db, account.email);
    if (state === "pending") {
      await leaveCheckoutPending(page);
    } else if (state === "failed") {
      await failCheckout(page, sim, account.email);
      await waitForTransactionStatus(db, userId, "FAILED");
    } else if (state === "invalid signature") {
      await payWithInvalidSignature(page);
      await waitForTransactionStatus(db, userId, "FAILED");
    }
    return { account, role, userId, state, setupComplete: false };
  }

  const { userId } = await createMember(page, db, account);
  switch (state) {
    case "expired":
      await db.expireMembership(userId);
      break;
    case "cancelled after the period end":
      await cancelMembership(page, role);
      expect((await db.currentSubscription(userId))?.cancelAtPeriodEnd, "cancelled at the period end").toBe(true);
      await db.expireMembership(userId);
      break;
    case "refunded":
      await refundMembership(sim, db, account.email, userId);
      break;
    case "renewal pending after expiry":
      await db.expireMembership(userId);
      await page.goto("/membership");
      await leaveCheckoutPending(page);
      break;
    case "renewal failed after expiry":
      await db.expireMembership(userId);
      await page.goto("/membership");
      await failCheckout(page, sim, account.email);
      await waitForTransactionStatus(db, userId, "FAILED");
      break;
    case "renewal with an invalid signature after expiry":
      await db.expireMembership(userId);
      await page.goto("/membership");
      await payWithInvalidSignature(page);
      await waitForTransactionStatus(db, userId, "FAILED");
      break;
  }
  return { account, role, userId, state, setupComplete: true };
}
