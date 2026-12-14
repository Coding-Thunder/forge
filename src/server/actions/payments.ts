"use server";

import { revalidatePath } from "next/cache";
import { inspectCheckoutSchema, reportCheckoutFailureSchema, verifyPaymentSchema } from "@/lib/validation/billing";
import { milestonePaymentOrderSchema, refundTransactionSchema } from "@/lib/validation/payments";
import type { CheckoutInspectionDTO, CheckoutOrderDTO, MilestonePaymentResultDTO } from "@/server/services/billing/types";
import {
  createMilestonePaymentOrder,
  inspectMilestoneCheckout,
  reportMilestoneCheckoutFailure,
  verifyMilestonePayment,
} from "@/server/services/payments/milestones";
import { refundTransaction } from "@/server/services/payments/refunds";
import { createAction } from "./_lib/action";

/**
 * Milestone payments through FORGE and admin refunds (docs/ARCHITECTURE.md
 * §21). Milestone payments are marketplace actions: they require membership
 * (the default) and a verified email. Refunds need admin.payments.manage.
 */

function revalidatePaymentPages(): void {
  revalidatePath("/client/payments");
  revalidatePath("/client/contracts", "layout");
  revalidatePath("/dashboard/projects", "layout");
  revalidatePath("/dashboard/earnings");
}

export const createMilestonePaymentOrderAction = createAction({
  name: "payments.create_milestone_order",
  schema: milestonePaymentOrderSchema,
  roles: ["CLIENT"],
  requireVerifiedEmail: true,
  rateLimit: { limit: 20, windowSec: 600 },
  handler: async (input, { actor }): Promise<CheckoutOrderDTO> => createMilestonePaymentOrder(actor, input.milestoneId),
});

export const verifyMilestonePaymentAction = createAction({
  name: "payments.verify_milestone_payment",
  schema: verifyPaymentSchema,
  roles: ["CLIENT"],
  rateLimit: { limit: 30, windowSec: 600 },
  handler: async (input, { actor }): Promise<MilestonePaymentResultDTO> => {
    const verified = await verifyMilestonePayment(actor, input);
    revalidatePaymentPages();
    return verified;
  },
});

export const reportMilestoneCheckoutFailureAction = createAction({
  name: "payments.report_failure",
  schema: reportCheckoutFailureSchema,
  roles: ["CLIENT"],
  rateLimit: { limit: 30, windowSec: 600 },
  handler: async (input, { actor }): Promise<{ reported: true }> => {
    await reportMilestoneCheckoutFailure(actor, input);
    revalidatePaymentPages();
    return { reported: true };
  },
});

export const inspectMilestoneCheckoutAction = createAction({
  name: "payments.check_status",
  schema: inspectCheckoutSchema,
  roles: ["CLIENT"],
  rateLimit: { limit: 30, windowSec: 600 },
  handler: async (input, { actor }): Promise<CheckoutInspectionDTO> => {
    const inspection = await inspectMilestoneCheckout(actor, input);
    revalidatePaymentPages();
    return inspection;
  },
});

export const refundTransactionAction = createAction({
  name: "payments.refund",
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
