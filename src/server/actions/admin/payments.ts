"use server";

import { revalidatePath } from "next/cache";
import {
  markPaymentReviewedSchema,
  payoutDetailsAccessSchema,
  processWithdrawalSchema,
  refundTransactionSchema,
} from "@/lib/validation/payments";
import { createAction } from "@/server/actions/_lib/action";
import { refundTransaction } from "@/server/services/payments/refunds";
import { markPaymentReviewed } from "@/server/services/payments/review";
import { getWithdrawalPayoutDetails, processWithdrawal } from "@/server/services/billing/withdrawals";
import type { PayoutDetailsDTO } from "@/server/services/billing/types";

/**
 * Payment actions on /admin/payments (F8). Refunds and withdrawal decisions
 * are F7's services; payout details are SUPER_ADMIN only and audited by F7.
 */

export const refundPaymentAction = createAction({
  name: "admin.refund_payment",
  schema: refundTransactionSchema,
  permission: "admin.payments.manage",
  rateLimit: { limit: 20, windowSec: 600 },
  successMessage: "Refund recorded. Razorpay returns the money to the original payment method.",
  handler: async (input, { actor }): Promise<{ refunded: true }> => {
    await refundTransaction(actor, input.transactionId, { reason: input.reason });
    revalidatePath("/admin/payments");
    revalidatePath("/admin/subscriptions");
    return { refunded: true };
  },
});

export const markPaymentReviewedAction = createAction({
  name: "admin.mark_payment_reviewed",
  schema: markPaymentReviewedSchema,
  permission: "admin.payments.manage",
  rateLimit: { limit: 60, windowSec: 600 },
  successMessage: "Marked as reviewed.",
  handler: async (input, { actor }): Promise<{ reviewed: true }> => {
    await markPaymentReviewed(actor, input.transactionId);
    revalidatePath("/admin/payments");
    revalidatePath("/admin");
    return { reviewed: true };
  },
});

const WITHDRAWAL_MESSAGES = {
  APPROVE: "Withdrawal approved. Pay it out, then mark it paid with the reference.",
  REJECT: "Withdrawal rejected. The freelancer was told why.",
  MARK_PAID: "Withdrawal marked as paid.",
} as const;

export const processWithdrawalAction = createAction({
  name: "admin.process_withdrawal",
  schema: processWithdrawalSchema,
  permission: "admin.payments.manage",
  rateLimit: { limit: 60, windowSec: 600 },
  successMessage: (data: { action: keyof typeof WITHDRAWAL_MESSAGES }) => WITHDRAWAL_MESSAGES[data.action],
  handler: async (input, { actor }): Promise<{ action: keyof typeof WITHDRAWAL_MESSAGES }> => {
    await processWithdrawal(actor, input.withdrawalId, { action: input.action, reference: input.reference, reason: input.reason });
    revalidatePath("/admin/payments");
    return { action: input.action };
  },
});

export const viewPayoutDetailsAction = createAction({
  name: "admin.view_payout_details",
  schema: payoutDetailsAccessSchema,
  roles: ["SUPER_ADMIN"],
  rateLimit: { limit: 30, windowSec: 600 },
  handler: async (input, { actor }): Promise<PayoutDetailsDTO> => getWithdrawalPayoutDetails(actor, input.withdrawalId),
});
