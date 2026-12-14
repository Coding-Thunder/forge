"use server";

import { revalidatePath } from "next/cache";
import {
  cancelWithdrawalSchema,
  payoutDetailsAccessSchema,
  processWithdrawalSchema,
  withdrawalRequestSchema,
} from "@/lib/validation/payments";
import type { PayoutDetailsDTO } from "@/server/services/billing/types";
import {
  cancelWithdrawal,
  getWithdrawalPayoutDetails,
  processWithdrawal,
  requestWithdrawal,
} from "@/server/services/billing/withdrawals";
import { createAction } from "./_lib/action";

/**
 * Withdrawal actions (docs/ARCHITECTURE.md §21): freelancers request and
 * cancel payouts of money collected through FORGE (members only, verified
 * email); admins with admin.payments.manage process them; payout details are
 * decrypted for a Super Admin only, and every view is audited.
 */

export const requestWithdrawalAction = createAction({
  name: "withdrawals.request",
  schema: withdrawalRequestSchema,
  roles: ["FREELANCER"],
  permission: "withdrawal.request",
  requireVerifiedEmail: true,
  rateLimit: { limit: 10, windowSec: 3600 },
  successMessage: "Withdrawal requested. FORGE reviews requests and settles them manually.",
  handler: async (input, { actor }): Promise<{ withdrawalId: string }> => {
    const payoutDetails =
      input.method === "UPI"
        ? { upiId: input.upiId }
        : { accountNumber: input.accountNumber, ifsc: input.ifsc, accountName: input.accountName };
    const created = await requestWithdrawal(actor, { amount: input.amount, method: input.method, payoutDetails });
    revalidatePath("/dashboard/earnings");
    return created;
  },
});

export const cancelWithdrawalAction = createAction({
  name: "withdrawals.cancel",
  schema: cancelWithdrawalSchema,
  roles: ["FREELANCER"],
  rateLimit: { limit: 20, windowSec: 3600 },
  successMessage: "Withdrawal request cancelled.",
  handler: async (input, { actor }): Promise<{ cancelled: true }> => {
    await cancelWithdrawal(actor, input.withdrawalId);
    revalidatePath("/dashboard/earnings");
    return { cancelled: true };
  },
});

export const processWithdrawalAction = createAction({
  name: "withdrawals.process",
  schema: processWithdrawalSchema,
  permission: "admin.payments.manage",
  rateLimit: { limit: 60, windowSec: 600 },
  successMessage: "Withdrawal updated.",
  handler: async (input, { actor }): Promise<{ updated: true }> => {
    await processWithdrawal(actor, input.withdrawalId, { action: input.action, reference: input.reference, reason: input.reason });
    revalidatePath("/admin/payments");
    return { updated: true };
  },
});

export const getWithdrawalPayoutDetailsAction = createAction({
  name: "withdrawals.payout_details",
  schema: payoutDetailsAccessSchema,
  roles: ["SUPER_ADMIN"],
  rateLimit: { limit: 30, windowSec: 600 },
  handler: async (input, { actor }): Promise<PayoutDetailsDTO> => getWithdrawalPayoutDetails(actor, input.withdrawalId),
});
