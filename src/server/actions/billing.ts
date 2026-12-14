"use server";

import { revalidatePath } from "next/cache";
import {
  createMembershipOrderSchema,
  emptyInputSchema,
  grantComplimentarySchema,
  inspectCheckoutSchema,
  recheckPaymentSchema,
  reportCheckoutFailureSchema,
  revokeMembershipSchema,
  verifyPaymentSchema,
} from "@/lib/validation/billing";
import {
  cancelMembership,
  createMembershipOrder,
  grantComplimentaryMembership,
  inspectMembershipCheckout,
  recheckMembershipPayment,
  reportCheckoutFailure,
  resumeMembership,
  revokeMembership,
  verifyMembershipPayment,
} from "@/server/services/billing/membership";
import type { CheckoutInspectionDTO, CheckoutOrderDTO, VerifiedPaymentDTO } from "@/server/services/billing/types";
import type { ReconcileOutcome } from "@/server/services/payments/reconciliation";
import { createAction } from "./_lib/action";

/**
 * Membership actions (docs/ARCHITECTURE.md §18, §21). The checkout,
 * verification, failure-reporting, status, "check again", cancel and resume
 * actions are the Payment Shield's own way in, so they are membership
 * "exempt" (allowlisted as "membership.*" in src/server/access/policy.ts) and
 * allow incomplete onboarding (the setup wizard's membership step). Amounts
 * are never inputs.
 * The Super Admin grant and revoke actions are staff actions.
 */

const MEMBERSHIP_PAGES = ["/membership", "/membership/status", "/dashboard/subscription", "/client/payments"] as const;

function revalidateMembershipPages(): void {
  for (const path of MEMBERSHIP_PAGES) revalidatePath(path);
  revalidatePath("/", "layout");
}

export const createMembershipOrderAction = createAction({
  name: "membership.create_order",
  schema: createMembershipOrderSchema,
  roles: ["CLIENT", "FREELANCER"],
  requireVerifiedEmail: true,
  allowIncompleteOnboarding: true,
  membership: "exempt",
  rateLimit: { limit: 10, windowSec: 600 },
  handler: async (input, { actor }): Promise<CheckoutOrderDTO> => createMembershipOrder(actor, input),
});

export const verifyMembershipPaymentAction = createAction({
  name: "membership.verify_payment",
  schema: verifyPaymentSchema,
  roles: ["CLIENT", "FREELANCER"],
  allowIncompleteOnboarding: true,
  membership: "exempt",
  rateLimit: { limit: 30, windowSec: 600 },
  handler: async (input, { actor }): Promise<VerifiedPaymentDTO> => {
    const verified = await verifyMembershipPayment(actor, input);
    revalidateMembershipPages();
    return verified;
  },
});

export const reportCheckoutFailureAction = createAction({
  name: "membership.report_failure",
  schema: reportCheckoutFailureSchema,
  roles: ["CLIENT", "FREELANCER"],
  allowIncompleteOnboarding: true,
  membership: "exempt",
  rateLimit: { limit: 30, windowSec: 600 },
  handler: async (input, { actor }): Promise<{ reported: true }> => {
    await reportCheckoutFailure(actor, input);
    revalidateMembershipPages();
    return { reported: true };
  },
});

export const inspectMembershipCheckoutAction = createAction({
  name: "membership.check_status",
  schema: inspectCheckoutSchema,
  roles: ["CLIENT", "FREELANCER"],
  allowIncompleteOnboarding: true,
  membership: "exempt",
  rateLimit: { limit: 30, windowSec: 600 },
  handler: async (input, { actor }): Promise<CheckoutInspectionDTO> => {
    const inspection = await inspectMembershipCheckout(actor, input);
    revalidateMembershipPages();
    return inspection;
  },
});

/** "Check again" on the payment status page: asks Razorpay about the viewer's own checkout (§21). */
export const recheckMembershipPaymentAction = createAction({
  name: "membership.recheck_payment",
  schema: recheckPaymentSchema,
  roles: ["CLIENT", "FREELANCER"],
  allowIncompleteOnboarding: true,
  membership: "exempt",
  rateLimit: { limit: 6, windowSec: 600 },
  handler: async (input, { actor }): Promise<{ outcome: ReconcileOutcome }> => {
    const result = await recheckMembershipPayment(actor, input);
    revalidateMembershipPages();
    return result;
  },
});

export const cancelMembershipAction = createAction({
  name: "membership.cancel",
  schema: emptyInputSchema,
  roles: ["CLIENT", "FREELANCER"],
  membership: "exempt",
  rateLimit: { limit: 10, windowSec: 600 },
  successMessage: "Your membership will end when the paid period ends. No reminders will be sent.",
  handler: async (_input, { actor }): Promise<{ cancelled: true }> => {
    await cancelMembership(actor);
    revalidateMembershipPages();
    return { cancelled: true };
  },
});

export const resumeMembershipAction = createAction({
  name: "membership.resume",
  schema: emptyInputSchema,
  roles: ["CLIENT", "FREELANCER"],
  membership: "exempt",
  rateLimit: { limit: 10, windowSec: 600 },
  successMessage: "Your membership continues. We will remind you before the paid period ends.",
  handler: async (_input, { actor }): Promise<{ resumed: true }> => {
    await resumeMembership(actor);
    revalidateMembershipPages();
    return { resumed: true };
  },
});

export const grantComplimentaryMembershipAction = createAction({
  name: "billing.grant_complimentary",
  schema: grantComplimentarySchema,
  roles: ["SUPER_ADMIN"],
  rateLimit: { limit: 30, windowSec: 600 },
  successMessage: "Complimentary membership granted.",
  handler: async (input, { actor }): Promise<{ granted: true }> => {
    await grantComplimentaryMembership(actor, input.userId, { months: input.months, reason: input.reason });
    revalidatePath("/admin/subscriptions");
    revalidatePath("/admin/users");
    return { granted: true };
  },
});

export const revokeMembershipAction = createAction({
  name: "billing.revoke_membership",
  schema: revokeMembershipSchema,
  roles: ["SUPER_ADMIN"],
  rateLimit: { limit: 30, windowSec: 600 },
  successMessage: "Membership revoked.",
  handler: async (input, { actor }): Promise<{ revoked: true }> => {
    await revokeMembership(actor, input.userId, { reason: input.reason });
    revalidatePath("/admin/subscriptions");
    revalidatePath("/admin/users");
    return { revoked: true };
  },
});
