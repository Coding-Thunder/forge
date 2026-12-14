import "server-only";
import { Types } from "mongoose";
import { z } from "zod";
import { WITHDRAWAL_STATUS_LABELS, type WithdrawalMethod } from "@/lib/domain/enums";
import { formatMoney } from "@/lib/money";
import { ACCOUNT_NUMBER_PATTERN, IFSC_PATTERN, UPI_ID_PATTERN } from "@/lib/validation/payments";
import { recordAudit } from "@/server/audit";
import { can } from "@/server/auth/rbac";
import type { Actor } from "@/server/auth/viewer";
import { connectDB } from "@/server/db/connect";
import { isObjectIdString, toId, toIso, toIsoOrNull } from "@/server/db/dto";
import { withTransaction } from "@/server/db/transaction";
import {
  ConflictError,
  DemoRestrictedError,
  EmailNotVerifiedError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from "@/server/errors";
import { logger } from "@/server/logger";
import { TransactionModel } from "@/server/models/transaction";
import { UserModel } from "@/server/models/user";
import { WithdrawalModel } from "@/server/models/withdrawal";
import { notify } from "@/server/notifications";
import { decryptSecret, encryptSecret } from "@/server/security/crypto";
import { nextSequence } from "@/server/services/counters";
import { getPlatformSettings } from "@/server/services/settings";
import { computeFreelancerBalance } from "./earnings";
import type { PayoutDetailsDTO, WithdrawalDTO } from "./types";

export { getFreelancerBalance } from "./earnings";

/**
 * Withdrawals (docs/ARCHITECTURE.md §21, §22): a freelancer asks FORGE to pay
 * out milestone payments collected through FORGE; an admin settles it
 * manually. Off by default (`features.withdrawalsEnabled`). FORGE never
 * promises payouts: a request is reviewed and may be rejected.
 *
 * - Payout details (a UPI id, or a bank account number plus IFSC) are
 *   encrypted (AES-256-GCM via `encryptSecret`) and only a masked copy is
 *   readable; `getWithdrawalPayoutDetails` (SUPER_ADMIN) decrypts them and
 *   audits every access.
 * - Requests are serialised per freelancer (a counter document is written in
 *   the same transaction), so two concurrent requests can never overdraw.
 * - Demo accounts and demo records never take part.
 */

export type PayoutDetailsInput =
  | { upiId: string }
  | { accountNumber: string; ifsc: string; accountName?: string | null };

export interface RequestWithdrawalInput {
  /** Paise. */
  amount: number;
  method: WithdrawalMethod;
  payoutDetails: PayoutDetailsInput;
}

const storedDetailsSchema = z.discriminatedUnion("method", [
  z.object({ method: z.literal("UPI"), upiId: z.string() }),
  z.object({
    method: z.literal("BANK_TRANSFER"),
    accountName: z.string().nullable(),
    accountNumber: z.string(),
    ifsc: z.string(),
  }),
]);
type StoredDetails = z.infer<typeof storedDetailsSchema>;

function normalisedDetails(method: WithdrawalMethod, details: PayoutDetailsInput): StoredDetails {
  if (method === "UPI") {
    const upiId = "upiId" in details ? details.upiId.trim().toLowerCase() : "";
    if (!UPI_ID_PATTERN.test(upiId)) throw new ValidationError(undefined, { upiId: ["Enter a UPI ID such as name@okaxis."] });
    return { method, upiId };
  }
  if (!("accountNumber" in details)) {
    throw new ValidationError(undefined, { accountNumber: ["Enter an account number of 9 to 18 digits."] });
  }
  const accountNumber = details.accountNumber.replace(/\s+/g, "");
  const ifsc = details.ifsc.trim().toUpperCase();
  const accountName = details.accountName?.trim() || null;
  const fieldErrors: Record<string, string[]> = {};
  if (!ACCOUNT_NUMBER_PATTERN.test(accountNumber)) fieldErrors.accountNumber = ["Enter an account number of 9 to 18 digits."];
  if (!IFSC_PATTERN.test(ifsc)) fieldErrors.ifsc = ["Enter an 11-character IFSC such as HDFC0001234."];
  if (Object.keys(fieldErrors).length > 0) throw new ValidationError(undefined, fieldErrors);
  return { method, accountName, accountNumber, ifsc };
}

/** "UPI ra•••@okaxis" or "Bank a/c ••••1234 (HDFC0001234)". */
export function maskPayoutDetails(details: StoredDetails): string {
  if (details.method === "UPI") {
    const [handle = "", provider = ""] = details.upiId.split("@");
    return `UPI ${handle.slice(0, 2)}•••@${provider}`;
  }
  return `Bank a/c ••••${details.accountNumber.slice(-4)} (${details.ifsc})`;
}

type LeanWithdrawal = {
  _id: Types.ObjectId;
  amount: number;
  status: WithdrawalDTO["status"];
  method: WithdrawalMethod;
  payoutDetailsMasked: string;
  reference?: string | null;
  rejectionReason?: string | null;
  createdAt: Date;
  processedAt?: Date | null;
  isDemo?: boolean;
};

function toWithdrawalDTO(doc: LeanWithdrawal): WithdrawalDTO {
  return {
    id: toId(doc._id),
    amount: doc.amount,
    status: doc.status,
    method: doc.method,
    payoutDetailsMasked: doc.payoutDetailsMasked,
    reference: doc.reference ?? null,
    rejectionReason: doc.rejectionReason ?? null,
    createdAt: toIso(doc.createdAt),
    processedAt: toIsoOrNull(doc.processedAt ?? null),
    isDemo: Boolean(doc.isDemo),
  };
}

/** A freelancer's withdrawal requests, newest first. */
export async function listWithdrawalsForFreelancer(userId: string, limit = 50): Promise<WithdrawalDTO[]> {
  if (!isObjectIdString(userId)) return [];
  await connectDB();
  const docs = await WithdrawalModel.find({ freelancer: userId }).sort({ createdAt: -1 }).limit(limit).lean();
  return docs.map(toWithdrawalDTO);
}

/** Notifies the staff who settle withdrawals (in-app only). */
async function notifyPayoutStaff(title: string, body: string, session: Parameters<typeof notify>[0]["session"]): Promise<void> {
  const staff = await UserModel.find({ role: { $in: ["ADMIN", "SUPER_ADMIN"] }, isDemo: false, deletedAt: null })
    .select({ _id: 1, role: 1 })
    .limit(25)
    .session(session ?? null)
    .lean();
  for (const member of staff) {
    if (!can(member.role, "admin.payments.manage")) continue;
    await notify({ userId: toId(member._id), type: "WITHDRAWAL_UPDATED", title, body, link: "/admin/payments", email: false, session });
  }
}

/**
 * FREELANCER: requests a payout of `amount` paise (withdrawals must be
 * enabled, the balance must cover it). Returns the new request's id.
 */
export async function requestWithdrawal(actor: Actor, input: RequestWithdrawalInput): Promise<{ withdrawalId: string }> {
  if (actor.role !== "FREELANCER") throw new ForbiddenError("Only freelancers can request withdrawals.");
  if (actor.isDemo) {
    throw new DemoRestrictedError("This is a demo account in FORGE's simulated marketplace, so it can't request withdrawals.");
  }
  if (!actor.emailVerified) throw new EmailNotVerifiedError();
  const settings = await getPlatformSettings();
  if (!settings.features.withdrawalsEnabled) throw new ConflictError("Withdrawals are not available on FORGE right now.");
  if (!Number.isInteger(input.amount) || input.amount < 100) {
    throw new ValidationError(undefined, { amount: ["Enter at least ₹1."] });
  }
  const details = normalisedDetails(input.method, input.payoutDetails);
  const masked = maskPayoutDetails(details);
  const encrypted = encryptSecret(JSON.stringify(details));
  await connectDB();

  const withdrawalId = await withTransaction(async (session) => {
    // Serialises this freelancer's requests: concurrent transactions conflict on this write and retry.
    await nextSequence(`withdrawal-request-${actor.id}`, session);
    const balance = await computeFreelancerBalance(actor.id, false, session);
    if (input.amount > balance.available) {
      throw new ValidationError(undefined, {
        amount: [
          balance.available > 0
            ? `You can withdraw up to ${formatMoney(balance.available)}.`
            : "You have no balance to withdraw yet.",
        ],
      });
    }
    const [withdrawal] = await WithdrawalModel.create(
      [
        {
          freelancer: actor.id,
          amount: input.amount,
          status: "REQUESTED",
          method: input.method,
          payoutDetailsMasked: masked,
          payoutDetailsEncrypted: encrypted,
          isDemo: false,
        },
      ],
      { session },
    );
    if (!withdrawal) throw new Error("requestWithdrawal: the request was not saved");
    await recordAudit({
      actor,
      action: "withdrawals.request",
      targetType: "withdrawal",
      targetId: toId(withdrawal._id),
      targetUserId: actor.id,
      metadata: { amount: input.amount, method: input.method, payoutDetails: masked },
      session,
    });
    await notifyPayoutStaff(
      "New withdrawal request",
      `${actor.fullName} asked for a payout of ${formatMoney(input.amount)} (${masked}).`,
      session,
    );
    return toId(withdrawal._id);
  });
  logger.info("withdrawals.requested", { withdrawalId, amount: input.amount, method: input.method });
  return { withdrawalId };
}

/** FREELANCER: cancels their own request while it is still REQUESTED. */
export async function cancelWithdrawal(actor: Actor, withdrawalId: string): Promise<void> {
  if (actor.role !== "FREELANCER") throw new ForbiddenError();
  if (!isObjectIdString(withdrawalId)) throw new NotFoundError("Withdrawal not found.");
  await connectDB();
  const existing = await WithdrawalModel.findOne({ _id: withdrawalId, freelancer: actor.id }).select({ status: 1 }).lean();
  if (!existing) throw new NotFoundError("Withdrawal not found.");
  await withTransaction(async (session) => {
    const updated = await WithdrawalModel.findOneAndUpdate(
      { _id: withdrawalId, freelancer: actor.id, status: "REQUESTED" },
      { $set: { status: "CANCELLED", processedAt: new Date() } },
      { session, returnDocument: "after" },
    ).lean();
    if (!updated) {
      throw new ConflictError(`This request is already ${WITHDRAWAL_STATUS_LABELS[existing.status].toLowerCase()} and can no longer be cancelled.`);
    }
    await recordAudit({
      actor,
      action: "withdrawals.cancel",
      targetType: "withdrawal",
      targetId: withdrawalId,
      targetUserId: actor.id,
      metadata: { amount: updated.amount },
      session,
    });
  });
}

const TRANSITIONS = {
  APPROVE: { from: ["REQUESTED"], to: "APPROVED" },
  REJECT: { from: ["REQUESTED", "APPROVED"], to: "REJECTED" },
  MARK_PAID: { from: ["REQUESTED", "APPROVED"], to: "PAID" },
} as const;

/**
 * admin.payments.manage: APPROVE, REJECT (with a reason) or MARK_PAID (with
 * the payout reference; records a WITHDRAWAL_PAYOUT transaction, provider
 * MANUAL). Audited; the freelancer is notified.
 */
export async function processWithdrawal(
  actor: Actor,
  withdrawalId: string,
  input: { action: "APPROVE" | "REJECT" | "MARK_PAID"; reference?: string; reason?: string },
): Promise<void> {
  if (!can(actor.role, "admin.payments.manage")) throw new ForbiddenError();
  const transition = TRANSITIONS[input.action];
  if (!transition) throw new ValidationError(undefined, { action: ["Choose approve, reject or mark paid."] });
  const reference = input.reference?.trim() ?? "";
  const reason = input.reason?.trim() ?? "";
  if (input.action === "MARK_PAID" && (reference.length < 2 || reference.length > 200)) {
    throw new ValidationError(undefined, { reference: ["Enter the payout reference (UTR or transfer id)."] });
  }
  if (input.action === "REJECT" && (reason.length < 3 || reason.length > 500)) {
    throw new ValidationError(undefined, { reason: ["Say why the request is rejected (3 to 500 characters)."] });
  }
  if (!isObjectIdString(withdrawalId)) throw new NotFoundError("Withdrawal not found.");
  await connectDB();
  const existing = await WithdrawalModel.findById(withdrawalId).lean();
  if (!existing) throw new NotFoundError("Withdrawal not found.");
  if (existing.isDemo) throw new DemoRestrictedError("Demo withdrawals are simulated and cannot be processed.");

  const now = new Date();
  await withTransaction(async (session) => {
    const updated = await WithdrawalModel.findOneAndUpdate(
      { _id: withdrawalId, status: { $in: [...transition.from] } },
      {
        $set: {
          status: transition.to,
          processedBy: new Types.ObjectId(actor.id),
          processedAt: now,
          ...(input.action === "MARK_PAID" ? { reference } : {}),
          ...(input.action === "REJECT" ? { rejectionReason: reason } : {}),
        },
      },
      { session, returnDocument: "after" },
    ).lean();
    if (!updated) {
      throw new ConflictError(`This request is ${WITHDRAWAL_STATUS_LABELS[existing.status].toLowerCase()}; refresh to see its current state.`);
    }
    if (input.action === "MARK_PAID") {
      const [payout] = await TransactionModel.create(
        [
          {
            user: updated.freelancer,
            kind: "WITHDRAWAL_PAYOUT",
            amount: updated.amount,
            currency: "INR",
            status: "RECORDED",
            provider: "MANUAL",
            environment: "NONE",
            capturedAt: now,
            refs: { withdrawal: updated._id },
            notes: `Payout reference ${reference}`,
            isDemo: false,
          },
        ],
        { session },
      );
      if (!payout) throw new Error("processWithdrawal: the payout record was not saved");
    }
    await recordAudit({
      actor,
      action: `withdrawals.${input.action.toLowerCase()}`,
      targetType: "withdrawal",
      targetId: withdrawalId,
      targetUserId: toId(updated.freelancer),
      metadata: {
        amount: updated.amount,
        from: existing.status,
        to: transition.to,
        ...(reference ? { reference } : {}),
        ...(reason ? { reason } : {}),
      },
      session,
    });
    const amount = formatMoney(updated.amount);
    const body =
      input.action === "APPROVE"
        ? `Your withdrawal request for ${amount} was approved. FORGE will send the payout to ${updated.payoutDetailsMasked}.`
        : input.action === "REJECT"
          ? `Your withdrawal request for ${amount} was not approved: ${reason}`
          : `FORGE sent ${amount} to ${updated.payoutDetailsMasked} (reference ${reference}).`;
    await notify({
      userId: toId(updated.freelancer),
      type: "WITHDRAWAL_UPDATED",
      title: `Withdrawal ${WITHDRAWAL_STATUS_LABELS[transition.to].toLowerCase()}`,
      body,
      link: "/dashboard/earnings",
      email: { subject: `Your FORGE withdrawal: ${WITHDRAWAL_STATUS_LABELS[transition.to].toLowerCase()}`, category: "BILLING" },
      session,
    });
  });
}

/** SUPER_ADMIN: the decrypted payout details of a request. Every access is audited. */
export async function getWithdrawalPayoutDetails(actor: Actor, withdrawalId: string): Promise<PayoutDetailsDTO> {
  if (actor.role !== "SUPER_ADMIN") throw new ForbiddenError("Only a Super Admin can view payout details.");
  if (!isObjectIdString(withdrawalId)) throw new NotFoundError("Withdrawal not found.");
  await connectDB();
  const doc = await WithdrawalModel.findById(withdrawalId).select("+payoutDetailsEncrypted").lean();
  if (!doc) throw new NotFoundError("Withdrawal not found.");
  await recordAudit({
    actor,
    action: "withdrawals.payout_details_viewed",
    targetType: "withdrawal",
    targetId: withdrawalId,
    targetUserId: toId(doc.freelancer),
    metadata: { method: doc.method, status: doc.status },
  });
  if (!doc.payoutDetailsEncrypted) throw new NotFoundError("This request has no stored payout details.");
  const details = storedDetailsSchema.parse(JSON.parse(decryptSecret(doc.payoutDetailsEncrypted)));
  return details.method === "UPI"
    ? { withdrawalId, method: "UPI", upiId: details.upiId, accountName: null, accountNumber: null, ifsc: null }
    : {
        withdrawalId,
        method: "BANK_TRANSFER",
        upiId: null,
        accountName: details.accountName,
        accountNumber: details.accountNumber,
        ifsc: details.ifsc,
      };
}
