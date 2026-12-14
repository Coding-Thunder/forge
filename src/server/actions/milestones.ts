"use server";

import { revalidatePath } from "next/cache";
import {
  addMilestoneSchema,
  approveMilestoneSchema,
  milestoneIdSchema,
  recordPaymentSchema,
  requestChangesSchema,
  submitMilestoneSchema,
  updateMilestoneSchema,
} from "@/lib/validation/milestones";
import {
  addMilestone,
  approveMilestone,
  cancelMilestone,
  confirmPaymentReceived,
  recordOffPlatformPayment,
  requestChanges,
  startMilestone,
  submitMilestone,
  updateMilestone,
  type MilestoneChangeResult,
} from "@/server/services/milestones/service";
import { createAction } from "./_lib/action";

/**
 * Milestone actions (F5): the freelancer starts and submits work and confirms
 * payments received; the client reviews work, plans milestones and records
 * payments made outside FORGE. Membership is required (Payment Shield
 * default); the services check the party, the contract and milestone states.
 */

function revalidateMilestonePages(result: MilestoneChangeResult): void {
  revalidatePath(`/client/contracts/${result.contractId}`);
  revalidatePath(`/dashboard/projects/${result.contractId}`);
  revalidatePath("/client/contracts");
  revalidatePath("/dashboard/projects");
  revalidatePath("/dashboard");
  revalidatePath("/client/dashboard");
}

function revalidatePaymentPages(result: MilestoneChangeResult): void {
  revalidateMilestonePages(result);
  revalidatePath("/dashboard/earnings");
  revalidatePath("/client/payments");
}

export const startMilestoneAction = createAction({
  name: "milestones.start",
  schema: milestoneIdSchema,
  roles: ["FREELANCER"],
  permission: "contract.participate",
  requireVerifiedEmail: true,
  successMessage: "Milestone started.",
  handler: async (input, { actor }): Promise<MilestoneChangeResult> => {
    const result = await startMilestone(actor, input.milestoneId);
    revalidateMilestonePages(result);
    return result;
  },
});

export const submitMilestoneAction = createAction({
  name: "milestones.submit",
  schema: submitMilestoneSchema,
  roles: ["FREELANCER"],
  permission: "contract.participate",
  requireVerifiedEmail: true,
  rateLimit: { limit: 60, windowSec: 3600 },
  successMessage: "Work submitted for review.",
  handler: async (input, { actor }): Promise<MilestoneChangeResult> => {
    const result = await submitMilestone(actor, input);
    revalidateMilestonePages(result);
    return result;
  },
});

export const approveMilestoneAction = createAction({
  name: "milestones.approve",
  schema: approveMilestoneSchema,
  roles: ["CLIENT"],
  permission: "contract.participate",
  requireVerifiedEmail: true,
  successMessage: "Milestone approved.",
  handler: async (input, { actor }): Promise<MilestoneChangeResult> => {
    const result = await approveMilestone(actor, input);
    revalidatePaymentPages(result);
    return result;
  },
});

export const requestChangesAction = createAction({
  name: "milestones.request_changes",
  schema: requestChangesSchema,
  roles: ["CLIENT"],
  permission: "contract.participate",
  requireVerifiedEmail: true,
  successMessage: "Changes requested.",
  handler: async (input, { actor }): Promise<MilestoneChangeResult> => {
    const result = await requestChanges(actor, input);
    revalidateMilestonePages(result);
    return result;
  },
});

export const addMilestoneAction = createAction({
  name: "milestones.add",
  schema: addMilestoneSchema,
  roles: ["CLIENT"],
  permission: "contract.participate",
  requireVerifiedEmail: true,
  rateLimit: { limit: 60, windowSec: 3600 },
  successMessage: "Milestone added.",
  handler: async (input, { actor }): Promise<MilestoneChangeResult> => {
    const result = await addMilestone(actor, input);
    revalidateMilestonePages(result);
    return result;
  },
});

export const updateMilestoneAction = createAction({
  name: "milestones.update",
  schema: updateMilestoneSchema,
  roles: ["CLIENT"],
  permission: "contract.participate",
  requireVerifiedEmail: true,
  successMessage: "Milestone updated.",
  handler: async (input, { actor }): Promise<MilestoneChangeResult> => {
    const result = await updateMilestone(actor, input);
    revalidateMilestonePages(result);
    return result;
  },
});

export const cancelMilestoneAction = createAction({
  name: "milestones.cancel",
  schema: milestoneIdSchema,
  roles: ["CLIENT"],
  permission: "contract.participate",
  requireVerifiedEmail: true,
  successMessage: "Milestone cancelled.",
  handler: async (input, { actor }): Promise<MilestoneChangeResult> => {
    const result = await cancelMilestone(actor, input.milestoneId);
    revalidateMilestonePages(result);
    return result;
  },
});

export const recordPaymentAction = createAction({
  name: "milestones.record_payment",
  schema: recordPaymentSchema,
  roles: ["CLIENT"],
  permission: "contract.participate",
  requireVerifiedEmail: true,
  successMessage: "Recorded as paid outside FORGE.",
  handler: async (input, { actor }): Promise<MilestoneChangeResult> => {
    const result = await recordOffPlatformPayment(actor, input);
    revalidatePaymentPages(result);
    return result;
  },
});

export const confirmPaymentAction = createAction({
  name: "milestones.confirm_payment",
  schema: milestoneIdSchema,
  roles: ["FREELANCER"],
  permission: "contract.participate",
  requireVerifiedEmail: true,
  successMessage: "Payment receipt confirmed.",
  handler: async (input, { actor }): Promise<MilestoneChangeResult> => {
    const result = await confirmPaymentReceived(actor, input.milestoneId);
    revalidatePaymentPages(result);
    return result;
  },
});
