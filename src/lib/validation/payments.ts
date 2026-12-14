import { z } from "zod";
import { WITHDRAWAL_METHODS } from "@/lib/domain/enums";
import { LIMITS } from "@/lib/domain/limits";
import { moneyRupees } from "@/lib/money";
import { objectIdSchema, trimmedString } from "./common";

/**
 * Milestone payments, refunds and withdrawals (docs/ARCHITECTURE.md §21),
 * shared by the server actions and the client forms. Forms take rupees; the
 * schemas output paise.
 */

export const milestonePaymentOrderSchema = z.object({ milestoneId: objectIdSchema });

export const refundTransactionSchema = z.object({
  transactionId: objectIdSchema,
  reason: trimmedString(3, 500),
});
export type RefundTransactionInput = z.infer<typeof refundTransactionSchema>;

/** Marks a payment flagged for review as reviewed (admin, §21). */
export const markPaymentReviewedSchema = z.object({ transactionId: objectIdSchema });

/** UPI virtual payment address: handle@provider. */
export const UPI_ID_PATTERN = /^[a-z0-9][a-z0-9._-]{1,255}@[a-z][a-z0-9.-]{1,63}$/;
/** Indian Financial System Code: 4 letters, a zero, 6 letters or digits. */
export const IFSC_PATTERN = /^[A-Z]{4}0[A-Z0-9]{6}$/;
/** Indian bank account numbers: 9 to 18 digits. */
export const ACCOUNT_NUMBER_PATTERN = /^\d{9,18}$/;

const compact = (value: string) => value.replace(/\s+/g, "");

/**
 * The withdrawal request form: an amount in rupees and either a UPI id or a
 * bank account (holder name, number and IFSC).
 */
export const withdrawalRequestSchema = z
  .object({
    amount: moneyRupees({ min: 1 }),
    method: z.enum(WITHDRAWAL_METHODS, { error: "Choose how you want to be paid." }),
    upiId: z.string().trim().toLowerCase().max(320).default(""),
    accountName: z.string().trim().max(LIMITS.personName.max).default(""),
    accountNumber: z.string().transform(compact).default(""),
    ifsc: z.string().trim().toUpperCase().default(""),
  })
  .superRefine((value, ctx) => {
    const issue = (path: string, message: string) => ctx.addIssue({ code: "custom", path: [path], message });
    if (value.method === "UPI") {
      if (!UPI_ID_PATTERN.test(value.upiId)) issue("upiId", "Enter a UPI ID such as name@okaxis.");
      return;
    }
    if (value.accountName.length < 2) issue("accountName", "Enter the account holder's name.");
    if (!ACCOUNT_NUMBER_PATTERN.test(value.accountNumber)) issue("accountNumber", "Enter an account number of 9 to 18 digits.");
    if (!IFSC_PATTERN.test(value.ifsc)) issue("ifsc", "Enter an 11-character IFSC such as HDFC0001234.");
  });
export type WithdrawalRequestFormInput = z.input<typeof withdrawalRequestSchema>;
export type WithdrawalRequestFormValues = z.output<typeof withdrawalRequestSchema>;

export const cancelWithdrawalSchema = z.object({ withdrawalId: objectIdSchema });

export const WITHDRAWAL_ACTIONS = ["APPROVE", "REJECT", "MARK_PAID"] as const;
export type WithdrawalAction = (typeof WITHDRAWAL_ACTIONS)[number];

export const processWithdrawalSchema = z
  .object({
    withdrawalId: objectIdSchema,
    action: z.enum(WITHDRAWAL_ACTIONS),
    reference: z.string().trim().max(LIMITS.withdrawal.referenceMax, "Use at most 200 characters.").optional(),
    reason: z.string().trim().max(LIMITS.withdrawal.rejectionReasonMax, "Use at most 500 characters.").optional(),
  })
  .superRefine((value, ctx) => {
    if (value.action === "MARK_PAID" && !value.reference) {
      ctx.addIssue({ code: "custom", path: ["reference"], message: "Enter the payout reference (UTR or transfer id)." });
    }
    if (value.action === "REJECT" && (!value.reason || value.reason.length < 3)) {
      ctx.addIssue({ code: "custom", path: ["reason"], message: "Say why the request is rejected." });
    }
  });
export type ProcessWithdrawalInput = z.infer<typeof processWithdrawalSchema>;

export const payoutDetailsAccessSchema = z.object({ withdrawalId: objectIdSchema });
