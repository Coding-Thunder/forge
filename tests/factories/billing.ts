import { createHash } from "node:crypto";
import { InvoiceModel, type InvoiceAttrs, type InvoiceDocument } from "@/server/models/invoice";
import { SubscriptionModel, type SubscriptionAttrs, type SubscriptionDocument } from "@/server/models/subscription";
import { TransactionModel, type TransactionAttrs, type TransactionDocument } from "@/server/models/transaction";
import { UserModel } from "@/server/models/user";
import { WebhookEventModel, type WebhookEventAttrs, type WebhookEventDocument } from "@/server/models/webhook-event";
import { WithdrawalModel, type WithdrawalAttrs, type WithdrawalDocument } from "@/server/models/withdrawal";
import { daysFromNow, nextFactoryId } from "./sequence";
import { createClientUser, createFreelancerUser } from "./users";

/**
 * Billing factories. Amounts are paise; Razorpay ids are test-mode shaped
 * (`order_test…`, `pay_test…`) and unique per file.
 */

/** A CAPTURED Razorpay TEST subscription payment of ₹99. */
export async function createTransaction(overrides: Partial<TransactionAttrs> = {}): Promise<TransactionDocument> {
  const n = nextFactoryId();
  const isDemo = overrides.isDemo ?? false;
  const user = overrides.user ?? (await createClientUser({ isDemo }))._id;
  return TransactionModel.create({
    user,
    kind: "SUBSCRIPTION_PAYMENT",
    amount: 9_900,
    status: "CAPTURED",
    provider: "RAZORPAY",
    environment: "TEST",
    razorpayOrderId: `order_test${String(n).padStart(8, "0")}`,
    razorpayPaymentId: `pay_test${String(n).padStart(8, "0")}`,
    signatureVerifiedAt: new Date(),
    capturedAt: new Date(),
    refs: {},
    isDemo,
    ...overrides,
  });
}

/**
 * An ACTIVE paid monthly membership in its first (introductory) period, funded
 * by a Razorpay TEST payment (`source` PAYMENT, `environment` TEST: counted in
 * tests, see `countedMembershipEnvironments()`). Real users may have only one
 * non-demo subscription.
 */
export async function createSubscription(overrides: Partial<SubscriptionAttrs> = {}): Promise<SubscriptionDocument> {
  const isDemo = overrides.isDemo ?? false;
  const user = overrides.user ?? (await createFreelancerUser({ isDemo }))._id;
  return SubscriptionModel.create({
    user,
    plan: "MONTHLY",
    source: "PAYMENT",
    environment: "TEST",
    priceApplied: 7_900,
    introApplied: true,
    status: "ACTIVE",
    currentPeriodStart: new Date(),
    currentPeriodEnd: daysFromNow(30),
    cancelAtPeriodEnd: false,
    periodsPaid: 1,
    introPeriodsUsed: 1,
    isDemo,
    ...overrides,
  });
}

/** A PAID TEST invoice for a transaction (creates the transaction unless given). */
export async function createInvoice(overrides: Partial<InvoiceAttrs> = {}): Promise<InvoiceDocument> {
  const n = nextFactoryId();
  const isDemo = overrides.isDemo ?? false;
  const transaction = overrides.transaction
    ? await TransactionModel.findById(overrides.transaction).orFail()
    : await createTransaction({ isDemo });
  const user = await UserModel.findById(overrides.user ?? transaction.user).orFail();
  const amount = transaction.amount;
  return InvoiceModel.create({
    number: `FORGE-${new Date().getFullYear()}-${String(n).padStart(6, "0")}`,
    user: user._id,
    transaction: transaction._id,
    lineItems: [{ description: "FORGE membership, monthly", quantity: 1, unitAmount: amount, amount }],
    subtotal: amount,
    tax: 0,
    total: amount,
    billingDetails: { name: user.fullName, email: user.email },
    seller: { name: "FORGE" },
    environment: "TEST",
    issuedAt: new Date(),
    status: "PAID",
    isDemo,
    ...overrides,
  });
}

/** A REQUESTED ₹5,000 UPI withdrawal. */
export async function createWithdrawal(overrides: Partial<WithdrawalAttrs> = {}): Promise<WithdrawalDocument> {
  const isDemo = overrides.isDemo ?? false;
  const freelancer = overrides.freelancer ?? (await createFreelancerUser({ isDemo }))._id;
  return WithdrawalModel.create({
    freelancer,
    amount: 500_000,
    status: "REQUESTED",
    method: "UPI",
    payoutDetailsMasked: "UPI ending ••••@okaxis",
    isDemo,
    ...overrides,
  });
}

/** A PROCESSED `payment.captured` webhook event. */
export async function createWebhookEvent(overrides: Partial<WebhookEventAttrs> = {}): Promise<WebhookEventDocument> {
  const n = nextFactoryId();
  return WebhookEventModel.create({
    provider: "RAZORPAY",
    eventId: `evt_test${String(n).padStart(8, "0")}`,
    event: "payment.captured",
    receivedAt: new Date(),
    processedAt: new Date(),
    status: "PROCESSED",
    payloadHash: createHash("sha256").update(`webhook-${n}`).digest("hex"),
    ...overrides,
  });
}
