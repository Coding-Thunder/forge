import { z } from "zod";
import { SUBSCRIPTION_PLANS } from "@/lib/domain/enums";
import { objectIdSchema, trimmedString } from "./common";

/**
 * Membership checkout and administration schemas (docs/ARCHITECTURE.md §18,
 * §21), shared by the server actions and the client components. The client
 * only names a plan: amounts are never part of an input.
 */

export const planSchema = z.enum(SUBSCRIPTION_PLANS, { error: "Choose the monthly or the annual membership." });

/** Razorpay ids (order_…, pay_…): letters, digits and underscores. */
export const razorpayIdSchema = z
  .string()
  .trim()
  .min(1, "Missing payment reference.")
  .max(64, "Invalid payment reference.")
  .regex(/^[A-Za-z0-9_]+$/, "Invalid payment reference.");

export const createMembershipOrderSchema = z.object({ plan: planSchema });
export type CreateMembershipOrderInput = z.infer<typeof createMembershipOrderSchema>;

/** The three values Razorpay Checkout hands to `options.handler`. */
export const verifyPaymentSchema = z.object({
  orderId: razorpayIdSchema,
  paymentId: razorpayIdSchema,
  signature: z.string().trim().min(1, "Missing payment signature.").max(256, "Invalid payment signature."),
});
export type VerifyPaymentInput = z.infer<typeof verifyPaymentSchema>;

/** Reported by the browser when Checkout says a payment failed; the reason is Razorpay's description. */
export const reportCheckoutFailureSchema = z.object({
  orderId: razorpayIdSchema,
  reason: z
    .string()
    .trim()
    .max(2000)
    .transform((value) => value.slice(0, 300)),
});
export type ReportCheckoutFailureInput = z.infer<typeof reportCheckoutFailureSchema>;

/** After Checkout closes: what happened to the order. */
export const inspectCheckoutSchema = z.object({ orderId: razorpayIdSchema });

/** "Check again" on the payment status page: the FORGE checkout (transaction) id. */
export const recheckPaymentSchema = z.object({ transactionId: objectIdSchema });

export const emptyInputSchema = z.object({});

export const COMPLIMENTARY_MONTHS_MIN = 1;
export const COMPLIMENTARY_MONTHS_MAX = 24;

export const grantComplimentarySchema = z.object({
  userId: objectIdSchema,
  months: z.coerce
    .number({ error: "Enter a number of months." })
    .int("Enter a whole number of months.")
    .min(COMPLIMENTARY_MONTHS_MIN, `Grant at least ${COMPLIMENTARY_MONTHS_MIN} month.`)
    .max(COMPLIMENTARY_MONTHS_MAX, `Grant at most ${COMPLIMENTARY_MONTHS_MAX} months.`),
  reason: trimmedString(3, 500),
});
export type GrantComplimentaryInput = z.infer<typeof grantComplimentarySchema>;

export const revokeMembershipSchema = z.object({
  userId: objectIdSchema,
  reason: trimmedString(3, 500),
});
export type RevokeMembershipInput = z.infer<typeof revokeMembershipSchema>;
