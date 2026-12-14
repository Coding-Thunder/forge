"use server";

import { revalidatePath } from "next/cache";
import {
  addDisputeEvidenceSchema,
  addDisputeNoteSchema,
  disputeIdSchema,
  openDisputeSchema,
  resolveDisputeSchema,
} from "@/lib/validation/disputes";
import {
  addDisputeEvidence,
  addDisputeNote,
  openDispute,
  resolveDispute,
  setDisputeUnderReview,
  type DisputeChangeResult,
} from "@/server/services/disputes/service";
import { createAction } from "./_lib/action";

/**
 * Dispute actions (F5). Parties open disputes and add evidence (membership
 * required, Payment Shield default); the FORGE team's actions
 * (admin.disputes.manage) back F8's admin pages. The services check parties,
 * states and permissions; admin actions are audited.
 */

function revalidateDisputePages(contractId: string, disputeId?: string): void {
  revalidatePath(`/client/contracts/${contractId}`);
  revalidatePath(`/dashboard/projects/${contractId}`);
  revalidatePath("/client/contracts");
  revalidatePath("/dashboard/projects");
  revalidatePath("/admin/disputes");
  if (disputeId) revalidatePath(`/admin/disputes/${disputeId}`);
}

export const openDisputeAction = createAction({
  name: "disputes.open",
  schema: openDisputeSchema,
  roles: ["CLIENT", "FREELANCER"],
  permission: "dispute.create",
  requireVerifiedEmail: true,
  rateLimit: { limit: 10, windowSec: 86_400 },
  successMessage: "Dispute opened. The FORGE team will review it.",
  handler: async (input, { actor }): Promise<DisputeChangeResult> => {
    const result = await openDispute(actor, input);
    revalidateDisputePages(result.contractId, result.disputeId);
    revalidatePath("/dashboard");
    revalidatePath("/client/dashboard");
    return result;
  },
});

export const addDisputeEvidenceAction = createAction({
  name: "disputes.add_evidence",
  schema: addDisputeEvidenceSchema,
  roles: ["CLIENT", "FREELANCER"],
  permission: "dispute.create",
  requireVerifiedEmail: true,
  rateLimit: { limit: 30, windowSec: 3600 },
  successMessage: "Evidence added.",
  handler: async (input, { actor }): Promise<DisputeChangeResult> => {
    const result = await addDisputeEvidence(actor, input);
    revalidateDisputePages(result.contractId, result.disputeId);
    return result;
  },
});

export const setDisputeUnderReviewAction = createAction({
  name: "disputes.set_under_review",
  schema: disputeIdSchema,
  roles: ["ADMIN", "SUPER_ADMIN"],
  permission: "admin.disputes.manage",
  successMessage: "Dispute marked as under review.",
  handler: async (input, { actor }): Promise<DisputeChangeResult> => {
    const result = await setDisputeUnderReview(actor, input.disputeId);
    revalidateDisputePages(result.contractId, result.disputeId);
    return result;
  },
});

export const addDisputeNoteAction = createAction({
  name: "disputes.add_note",
  schema: addDisputeNoteSchema,
  roles: ["ADMIN", "SUPER_ADMIN"],
  permission: "admin.disputes.manage",
  successMessage: "Note added.",
  handler: async (input, { actor }): Promise<DisputeChangeResult> => {
    const result = await addDisputeNote(actor, input.disputeId, input.body);
    revalidatePath("/admin/disputes");
    revalidatePath(`/admin/disputes/${result.disputeId}`);
    return result;
  },
});

export const resolveDisputeAction = createAction({
  name: "disputes.resolve",
  schema: resolveDisputeSchema,
  roles: ["ADMIN", "SUPER_ADMIN"],
  permission: "admin.disputes.manage",
  successMessage: "Dispute resolved.",
  handler: async (input, { actor }): Promise<{ disputeId: string }> => {
    await resolveDispute(actor, input.disputeId, { outcome: input.outcome, note: input.note });
    revalidatePath("/client/contracts", "layout");
    revalidatePath("/dashboard/projects", "layout");
    revalidatePath("/admin/disputes");
    revalidatePath(`/admin/disputes/${input.disputeId}`);
    revalidatePath("/admin/contracts");
    return { disputeId: input.disputeId };
  },
});
