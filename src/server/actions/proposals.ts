"use server";

import { revalidatePath } from "next/cache";
import type { ProposalStatus } from "@/lib/domain/enums";
import {
  clientNoteSchema,
  proposalIdSchema,
  rejectProposalSchema,
  submitProposalSchema,
  updateProposalSchema,
  withdrawProposalSchema,
} from "@/lib/validation/proposals";
import {
  rejectProposal,
  setClientNote,
  shortlistProposal,
  submitProposal,
  unshortlistProposal,
  updateProposal,
  withdrawProposal,
} from "@/server/services/proposals/service";
import { createAction } from "./_lib/action";

/**
 * Proposal actions (F4): freelancers send, edit and withdraw proposals;
 * clients shortlist, decline and keep private notes. Membership is required
 * (Payment Shield default); the services check ownership, status and limits.
 */

function revalidateProposalPages(proposal: { proposalId: string; jobId: string }): void {
  revalidatePath("/dashboard/applications");
  revalidatePath(`/dashboard/applications/${proposal.proposalId}`);
  revalidatePath("/dashboard");
  revalidatePath(`/client/jobs/${proposal.jobId}`);
  revalidatePath("/client/jobs");
  revalidatePath("/client/applications");
  revalidatePath("/jobs/[slug]", "page");
}

export const submitProposalAction = createAction({
  name: "proposals.submit",
  schema: submitProposalSchema,
  roles: ["FREELANCER"],
  permission: "proposal.create",
  requireVerifiedEmail: true,
  rateLimit: { limit: 20, windowSec: 3600 },
  successMessage: "Proposal sent.",
  handler: async (input, { actor }): Promise<{ proposalId: string; jobId: string; reapplied: boolean }> => {
    const result = await submitProposal(actor, input);
    revalidateProposalPages(result);
    revalidatePath("/dashboard/invitations");
    return result;
  },
});

export const updateProposalAction = createAction({
  name: "proposals.update",
  schema: updateProposalSchema,
  roles: ["FREELANCER"],
  permission: "proposal.manage_own",
  requireVerifiedEmail: true,
  rateLimit: { limit: 30, windowSec: 3600 },
  successMessage: "Proposal updated.",
  handler: async (input, { actor }): Promise<{ proposalId: string; jobId: string }> => {
    const result = await updateProposal(actor, input);
    revalidateProposalPages(result);
    return result;
  },
});

export const withdrawProposalAction = createAction({
  name: "proposals.withdraw",
  schema: withdrawProposalSchema,
  roles: ["FREELANCER"],
  permission: "proposal.manage_own",
  requireVerifiedEmail: true,
  successMessage: "Proposal withdrawn.",
  handler: async (input, { actor }): Promise<{ proposalId: string; jobId: string }> => {
    const result = await withdrawProposal(actor, input);
    revalidateProposalPages(result);
    return result;
  },
});

interface ReviewData {
  proposalId: string;
  jobId: string;
  status: ProposalStatus;
}

export const shortlistProposalAction = createAction({
  name: "proposals.shortlist",
  schema: proposalIdSchema,
  roles: ["CLIENT"],
  permission: "proposal.review",
  requireVerifiedEmail: true,
  successMessage: "Added to your shortlist.",
  handler: async (input, { actor }): Promise<ReviewData> => {
    const result = await shortlistProposal(actor, input.proposalId);
    revalidateProposalPages(result);
    return result;
  },
});

export const unshortlistProposalAction = createAction({
  name: "proposals.unshortlist",
  schema: proposalIdSchema,
  roles: ["CLIENT"],
  permission: "proposal.review",
  requireVerifiedEmail: true,
  successMessage: "Removed from your shortlist.",
  handler: async (input, { actor }): Promise<ReviewData> => {
    const result = await unshortlistProposal(actor, input.proposalId);
    revalidateProposalPages(result);
    return result;
  },
});

export const rejectProposalAction = createAction({
  name: "proposals.reject",
  schema: rejectProposalSchema,
  roles: ["CLIENT"],
  permission: "proposal.review",
  requireVerifiedEmail: true,
  successMessage: "Proposal declined. The freelancer has been told.",
  handler: async (input, { actor }): Promise<ReviewData> => {
    const result = await rejectProposal(actor, input);
    revalidateProposalPages(result);
    return result;
  },
});

export const setClientNoteAction = createAction({
  name: "proposals.client_note",
  schema: clientNoteSchema,
  roles: ["CLIENT"],
  permission: "proposal.review",
  rateLimit: { limit: 120, windowSec: 3600 },
  successMessage: "Note saved.",
  handler: async (input, { actor }): Promise<{ proposalId: string; jobId: string }> => {
    const result = await setClientNote(actor, input);
    revalidatePath(`/client/jobs/${result.jobId}`);
    return result;
  },
});
