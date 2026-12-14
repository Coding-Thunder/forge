import "server-only";
import { Types } from "mongoose";
import type { Actor } from "@/server/auth/viewer";
import { PENDING_CHECKOUT_WINDOW_MS } from "@/server/billing/entitlements";
import { connectDB } from "@/server/db/connect";
import { isObjectIdString, toId } from "@/server/db/dto";
import { ConflictError, DemoRestrictedError, EmailNotVerifiedError, ForbiddenError, NotFoundError } from "@/server/errors";
import { logger } from "@/server/logger";
import { ContractModel } from "@/server/models/contract";
import { MilestoneModel } from "@/server/models/milestone";
import { TransactionModel } from "@/server/models/transaction";
import { razorpayApi, RazorpayApiError } from "@/server/payments/razorpay";
import { assertSameDataRealm } from "@/server/security/demo-guard";
import { environmentOf, requireOpenCheckout } from "@/server/services/billing/shared";
import type { CheckoutInspectionDTO, CheckoutOrderDTO, MilestonePaymentResultDTO } from "@/server/services/billing/types";
import { getPlatformSettings } from "@/server/services/settings";
import { inspectOwnCheckout, reportOwnCheckoutFailure, verifyCheckoutPayment } from "./fulfilment";

export type { CheckoutOrderDTO } from "@/server/services/billing/types";

/**
 * Milestone payments through FORGE (docs/ARCHITECTURE.md §21, §22): only for
 * contracts in RAZORPAY payment mode (an admin setting, off by default;
 * OFF_PLATFORM contracts record payments instead). The client of the contract
 * pays an APPROVED, unpaid milestone of an ACTIVE, COMPLETED or CANCELLED
 * contract (cancelling a contract cancels its milestones that were not
 * approved, so on a cancelled contract only the approved, unpaid ones are
 * payable); the amount is the milestone's, read on the server. Fulfilment
 * (`fulfilOrder`) calls the contracts domain's `markMilestonePaidOnPlatform`.
 * FORGE never claims escrow or payment protection; demo contracts never
 * receive payments.
 */

const PAYABLE_CONTRACT_STATUSES = new Set(["ACTIVE", "COMPLETED", "CANCELLED"]);
const UNPAID_STATUSES = new Set(["UNPAID", "PENDING"]);

/**
 * Creates (or reuses) the Razorpay order for a milestone. An open order for
 * the same milestone and amount is reused, so two tabs can never pay one
 * milestone twice (Razorpay refuses a second payment of a paid order).
 */
export async function createMilestonePaymentOrder(actor: Actor, milestoneId: string): Promise<CheckoutOrderDTO> {
  if (actor.role !== "CLIENT") throw new ForbiddenError("Only the client of a contract pays its milestones.");
  if (actor.isDemo) {
    throw new DemoRestrictedError("This is a demo account in FORGE's simulated marketplace, so it can't make payments.");
  }
  if (!actor.emailVerified) throw new EmailNotVerifiedError("Verify your email address before paying. Your receipts are sent there.");
  if (!isObjectIdString(milestoneId)) throw new NotFoundError("Milestone not found.");
  await connectDB();
  const milestone = await MilestoneModel.findById(milestoneId).lean();
  if (!milestone) throw new NotFoundError("Milestone not found.");
  const contract = await ContractModel.findById(milestone.contract).lean();
  if (!contract || toId(contract.client) !== actor.id) throw new NotFoundError("Milestone not found.");
  if (contract.isDemo || milestone.isDemo) {
    throw new DemoRestrictedError("This is a sample contract in FORGE's simulated marketplace, so it can't receive payments.");
  }
  assertSameDataRealm(actor, { isDemo: Boolean(contract.isDemo) });
  if (contract.paymentMode !== "RAZORPAY") {
    throw new ConflictError("This contract is settled directly between you and the freelancer. Record the payment on the contract instead.");
  }
  if (!PAYABLE_CONTRACT_STATUSES.has(contract.status)) {
    throw new ConflictError("Payments are paused while this contract is not active.");
  }
  if (milestone.status !== "APPROVED") {
    throw new ConflictError(
      contract.status === "CANCELLED"
        ? "This contract is cancelled. Only its approved milestones can still be paid."
        : "Approve the milestone before paying for it.",
    );
  }
  if (!UNPAID_STATUSES.has(milestone.payment.status)) throw new ConflictError("This milestone has already been paid.");

  const config = requireOpenCheckout();
  const environment = environmentOf(config);
  const settings = await getPlatformSettings();
  const currency = settings.pricing.currency;
  const description = `Milestone: ${milestone.title}`.slice(0, 250);
  const now = Date.now();

  const open = await TransactionModel.findOne({
    "refs.milestone": milestone._id,
    kind: "MILESTONE_PAYMENT",
    environment,
    status: { $in: ["CREATED", "PENDING"] },
  })
    .sort({ createdAt: -1 })
    .lean();
  if (open?.status === "PENDING") {
    throw new ConflictError("A payment for this milestone is being confirmed. Check again in a few minutes.");
  }
  const reusable =
    open && open.razorpayOrderId && open.amount === milestone.amount && toId(open.user) === actor.id && now - open.createdAt.getTime() < PENDING_CHECKOUT_WINDOW_MS
      ? open
      : null;

  const base = {
    keyId: config.keyId,
    currency,
    name: settings.billing.sellerName || "FORGE",
    description,
    prefill: { name: actor.fullName, email: actor.email },
    checkoutUrl: config.checkoutUrl,
    testMode: config.mode === "test",
  } as const;
  if (reusable?.razorpayOrderId) {
    return { ...base, transactionId: toId(reusable._id), orderId: reusable.razorpayOrderId, amount: reusable.amount };
  }

  const transactionId = new Types.ObjectId();
  const order = await razorpayApi.createOrder(
    {
      amount: milestone.amount,
      currency,
      receipt: transactionId.toHexString(),
      notes: {
        userId: actor.id,
        kind: "MILESTONE_PAYMENT",
        milestoneId: toId(milestone._id),
        contractId: toId(contract._id),
        environment,
        transactionId: transactionId.toHexString(),
      },
    },
    config,
  );
  if (order.amount !== milestone.amount || order.currency !== currency) {
    logger.error("payments.milestone_order_mismatch", { transactionId: transactionId.toHexString(), orderId: order.id });
    throw new RazorpayApiError("invalid_response");
  }
  await TransactionModel.create({
    _id: transactionId,
    user: actor.id,
    counterparty: contract.freelancer,
    kind: "MILESTONE_PAYMENT",
    amount: milestone.amount,
    currency,
    status: "CREATED",
    provider: "RAZORPAY",
    environment,
    razorpayOrderId: order.id,
    refs: { contract: contract._id, milestone: milestone._id },
    breakdown: { subtotal: milestone.amount, tax: 0, taxLabel: null },
    isDemo: false,
  });
  logger.info("payments.milestone_order_created", { transactionId: transactionId.toHexString(), environment });
  return { ...base, transactionId: transactionId.toHexString(), orderId: order.id, amount: milestone.amount };
}

/** Checkout's success callback for a milestone payment: PAID once captured, PENDING while Razorpay confirms. */
export async function verifyMilestonePayment(
  actor: Actor,
  input: { orderId: string; paymentId: string; signature: string },
): Promise<MilestonePaymentResultDTO> {
  if (actor.role !== "CLIENT") throw new ForbiddenError("Only the client of a contract pays its milestones.");
  const verified = await verifyCheckoutPayment(actor, input, "MILESTONE_PAYMENT");
  return { status: verified.status === "CAPTURED" ? "PAID" : "PENDING", transactionId: verified.transactionId };
}

export async function reportMilestoneCheckoutFailure(actor: Actor, input: { orderId: string; reason: string }): Promise<void> {
  if (actor.role !== "CLIENT") throw new ForbiddenError("Only the client of a contract pays its milestones.");
  await reportOwnCheckoutFailure(actor, input, "MILESTONE_PAYMENT");
}

export async function inspectMilestoneCheckout(actor: Actor, input: { orderId: string }): Promise<CheckoutInspectionDTO> {
  if (actor.role !== "CLIENT") throw new ForbiddenError("Only the client of a contract pays its milestones.");
  return inspectOwnCheckout(actor, input.orderId, "MILESTONE_PAYMENT");
}
