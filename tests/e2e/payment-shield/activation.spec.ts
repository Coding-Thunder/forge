// What: membership activation through Razorpay (simulator): a verified payment activates exactly once, records the payment and issues one invoice and one receipt; duplicate and replayed webhook deliveries change nothing; forged webhooks are rejected and unlock nothing.
// Inputs: new accounts taken through the wizard to the membership step, the simulator's Checkout modal, scoped webhook settings, replay and forge controls, and forge_e2e.
// Outputs: Playwright results tagged @payment-shield.
import type { Page } from "@playwright/test";
import type { E2EDatabase } from "../support/db";
import { expect, test } from "../support/fixtures";
import { continueAfterMembership, finishWelcome, newAccountAtMembershipStep, type MemberRole } from "../support/flows/onboarding";
import { latestSimPayment, payForMembership } from "../support/flows/payments";
import { billingPath, leaveCheckoutPending } from "../support/flows/shield";
import { dataCell, dataRow, mainHeading } from "../support/flows/ui";

const ROLES: readonly MemberRole[] = ["FREELANCER", "CLIENT"];
const DAY_MS = 24 * 60 * 60 * 1000;

async function userIdOf(db: E2EDatabase, email: string): Promise<string> {
  const user = await db.findUserByEmail(email);
  if (!user) throw new Error(`No user ${email}`);
  return user._id.toHexString();
}

/** Exactly one activation: one captured payment, one paid period, one invoice, one receipt, one notification. */
async function expectSingleActivation(db: E2EDatabase, userId: string, email: string, paymentId: string): Promise<void> {
  const captured = await db.transactionsFor(userId, { kind: "SUBSCRIPTION_PAYMENT", status: "CAPTURED" });
  expect(captured, "one captured membership payment").toHaveLength(1);
  expect(captured[0]?.razorpayPaymentId).toBe(paymentId);
  expect(captured[0]?.amount).toBe(7900);

  const subscription = await db.currentSubscription(userId);
  expect(subscription?.status).toBe("ACTIVE");
  expect(subscription?.periodsPaid, "one paid period").toBe(1);
  const periodDays = ((subscription?.currentPeriodEnd?.getTime() ?? 0) - Date.now()) / DAY_MS;
  expect(periodDays, "one calendar month from now").toBeGreaterThan(27);
  expect(periodDays).toBeLessThan(32);

  const invoices = await db.invoicesFor(userId);
  expect(invoices, "one invoice").toHaveLength(1);
  expect(invoices[0]?.total).toBe(7900);
  expect(invoices[0]?.status).toBe("PAID");

  const receipts = await db.emailsTo(email, /Receipt /);
  expect(receipts, "one receipt email").toHaveLength(1);
  // No test-mode wording for members (§21): the payment environment is an admin-only label.
  expect(receipts[0]?.subject).toBe(`Receipt ${String(invoices[0]?.number)}`);

  const activated = (await db.notificationsFor(userId)).filter((item) => item.type === "SUBSCRIPTION_ACTIVATED");
  expect(activated, "one activation notification").toHaveLength(1);
}

/** Pays from the wizard's membership step and finishes setup on the dashboard. */
async function payAndFinish(page: Page, role: MemberRole): Promise<void> {
  await payForMembership(page, "MONTHLY", { expectedAmount: "₹79" });
  await continueAfterMembership(page, role);
  await finishWelcome(page, role);
}

test.describe("Payment Shield: activation", { tag: "@payment-shield" }, () => {
  for (const role of ROLES) {
    test(`${role.toLowerCase()}: a successful payment activates once, records the payment and issues the receipt and invoice`, async ({
      page,
      db,
      sim,
      newAccount,
    }) => {
      const account = newAccount(role);
      await newAccountAtMembershipStep(page, db, account);
      const userId = await userIdOf(db, account.email);

      await test.step("pay in Checkout: the server verifies the payment and setup continues", () => payAndFinish(page, role));

      const payment = await latestSimPayment(sim, account.email, (item) => item.status === "captured");
      await test.step("Razorpay's webhooks arrive after the verification and are accepted", async () => {
        const deliveries = await sim.waitForDeliveries({ paymentId: payment.id }, 3);
        expect(deliveries.map((item) => item.event).sort()).toEqual(["order.paid", "payment.authorized", "payment.captured"]);
        for (const delivery of deliveries) expect(delivery.status, `${delivery.event} answered`).toBe(200);
      });

      await test.step("exactly one activation in forge_e2e", () => expectSingleActivation(db, userId, account.email, payment.id));

      await test.step("billing history lists the payment with its invoice; the invoice page opens", async () => {
        const invoice = (await db.invoicesFor(userId))[0];
        const number = String(invoice?.number);
        await page.goto(billingPath(role));
        const row = dataRow(page, "Membership payments", number);
        await expect(row).toHaveCount(1);
        await expect(await dataCell(page, "Membership payments", row, "Amount")).toHaveText("₹79");
        await expect(await dataCell(page, "Membership payments", row, "Status")).toContainText("Paid");
        await row.getByRole("link", { name: number }).click();
        await page.waitForURL(new RegExp(`/invoices/${String(invoice?._id)}$`));
        await expect(mainHeading(page)).toHaveText(number);
        await expect(page.getByRole("article", { name: number })).toContainText(account.email);
        await expect(page.getByRole("table", { name: "Invoice items" })).toContainText(/FORGE monthly membership, .+ to .+/);
        await expect(page.getByText(/test mode/i)).toHaveCount(0);
      });
    });
  }

  test("duplicate and replayed webhook deliveries activate once and issue one invoice", async ({ page, db, sim, newAccount }) => {
    const account = newAccount("CLIENT");
    await newAccountAtMembershipStep(page, db, account);
    const userId = await userIdOf(db, account.email);
    await sim.configure({ scope: { email: account.email }, duplicateDeliveries: 3 });
    try {
      await test.step("pay in Checkout", () => payAndFinish(page, "CLIENT"));
      const payment = await latestSimPayment(sim, account.email, (item) => item.status === "captured");

      await test.step("every event arrives three times; the copies are acknowledged as duplicates", async () => {
        const deliveries = await sim.waitForDeliveries({ paymentId: payment.id }, 9);
        expect(deliveries.filter((item) => item.kind === "duplicate")).toHaveLength(6);
        for (const delivery of deliveries) expect(delivery.status, `${delivery.kind} ${delivery.event}`).toBe(200);
        for (const delivery of deliveries.filter((item) => item.kind === "duplicate")) expect(delivery.responseBody).toContain('"duplicate":true');
      });

      await test.step("a replay of payment.captured is acknowledged and changes nothing", async () => {
        const { events } = await sim.state({ paymentId: payment.id });
        const captured = events.find((item) => item.event === "payment.captured");
        expect(captured, "the payment.captured event").toBeTruthy();
        const replay = await sim.replayWebhook(captured?.id ?? "");
        expect(replay.status).toBe(200);
        expect(replay.responseBody).toContain('"duplicate":true');
        const stored = await db.webhookEvents({ eventId: captured?.id ?? "" });
        expect(stored, "the event is stored once").toHaveLength(1);
      });

      await test.step("still exactly one activation", () => expectSingleActivation(db, userId, account.email, payment.id));
    } finally {
      await sim.clearScope({ email: account.email });
    }
  });

  test("forged webhooks are rejected and unlock nothing; the real confirmation still works", async ({ page, db, sim, newAccount }) => {
    const account = newAccount("FREELANCER");
    await newAccountAtMembershipStep(page, db, account);
    const userId = await userIdOf(db, account.email);

    await test.step("leave a payment pending", () => leaveCheckoutPending(page));
    const pending = (await sim.paymentsFor(account.email)).find((item) => item.status === "created");
    expect(pending, "the pending simulator payment").toBeTruthy();
    const paymentId = pending?.id ?? "";
    const orderId = pending?.order_id ?? "";

    await test.step("forged payment.captured and order.paid events are refused with 400", async () => {
      for (const event of ["payment.captured", "order.paid"]) {
        const delivery = await sim.forgeWebhook({ event, paymentId, orderId });
        expect(delivery.signatureValid).toBe(false);
        expect(delivery.status, `forged ${event}`).toBe(400);
        expect(await db.webhookEvents({ eventId: delivery.eventId }), "a forged event is never stored").toHaveLength(0);
      }
    });

    await test.step("nothing is unlocked", async () => {
      expect(await db.transactionsFor(userId, { status: "CAPTURED" })).toHaveLength(0);
      expect((await db.currentSubscription(userId))?.status ?? null).not.toBe("ACTIVE");
      const tab = await page.context().newPage();
      await tab.goto("/dashboard");
      await tab.waitForURL(/\/onboarding(\?|$)/);
      await tab.close();
      await expect(page.getByText("Waiting for Razorpay to confirm your payment")).toBeVisible();
    });

    await test.step("Razorpay's real, signed confirmation activates the membership", async () => {
      await sim.completePayment(paymentId);
      await expect(page.getByText(/^Payment received\. Your membership is active until /)).toBeVisible({ timeout: 30_000 });
      await expectSingleActivation(db, userId, account.email, paymentId);
    });
  });
});
