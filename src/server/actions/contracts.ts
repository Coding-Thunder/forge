"use server";

import { revalidatePath } from "next/cache";
import {
  cancelContractSchema,
  contractIdSchema,
  createContractSchema,
  declineOfferSchema,
  withdrawOfferSchema,
} from "@/lib/validation/contracts";
import {
  acceptOffer,
  cancelContract,
  completeContract,
  createContractFromProposal,
  declineOffer,
  withdrawOffer,
  type ContractChangeResult,
} from "@/server/services/contracts/service";
import { createAction } from "./_lib/action";

/**
 * Contract actions (F5): the client sends, withdraws, completes and cancels;
 * the freelancer accepts, declines and cancels. Membership is required
 * (Payment Shield default) and the email must be verified; the services check
 * that the actor is the right party and that the contract is in the right
 * state.
 */

function revalidateContractPages(): void {
  revalidatePath("/client/contracts", "layout");
  revalidatePath("/dashboard/projects", "layout");
  revalidatePath("/dashboard");
  revalidatePath("/client/dashboard");
}

/** An offer changes the proposal too (accepted, or back on the shortlist). */
function revalidateOfferPages(): void {
  revalidateContractPages();
  revalidatePath("/dashboard/applications", "layout");
  revalidatePath("/client/applications");
  revalidatePath("/client/jobs", "layout");
}

export const createContractAction = createAction({
  name: "contracts.create",
  schema: createContractSchema,
  roles: ["CLIENT"],
  permission: "contract.participate",
  requireVerifiedEmail: true,
  rateLimit: { limit: 30, windowSec: 3600 },
  successMessage: "Contract offer sent.",
  handler: async (input, { actor }): Promise<{ contractId: string }> => {
    const result = await createContractFromProposal(actor, input);
    revalidateOfferPages();
    return result;
  },
});

export const acceptOfferAction = createAction({
  name: "contracts.accept_offer",
  schema: contractIdSchema,
  roles: ["FREELANCER"],
  permission: "contract.participate",
  requireVerifiedEmail: true,
  successMessage: "Offer accepted. The contract is active.",
  handler: async (input, { actor }): Promise<ContractChangeResult> => {
    const result = await acceptOffer(actor, input.contractId);
    revalidateOfferPages();
    return result;
  },
});

export const declineOfferAction = createAction({
  name: "contracts.decline_offer",
  schema: declineOfferSchema,
  roles: ["FREELANCER"],
  permission: "contract.participate",
  requireVerifiedEmail: true,
  successMessage: "Offer declined.",
  handler: async (input, { actor }): Promise<ContractChangeResult> => {
    const result = await declineOffer(actor, input);
    revalidateOfferPages();
    return result;
  },
});

export const withdrawOfferAction = createAction({
  name: "contracts.withdraw_offer",
  schema: withdrawOfferSchema,
  roles: ["CLIENT"],
  permission: "contract.participate",
  requireVerifiedEmail: true,
  successMessage: "Offer withdrawn.",
  handler: async (input, { actor }): Promise<ContractChangeResult> => {
    const result = await withdrawOffer(actor, input);
    revalidateOfferPages();
    return result;
  },
});

export const completeContractAction = createAction({
  name: "contracts.complete",
  schema: contractIdSchema,
  roles: ["CLIENT"],
  permission: "contract.participate",
  requireVerifiedEmail: true,
  successMessage: "Contract completed. You can now leave a review.",
  handler: async (input, { actor }): Promise<ContractChangeResult> => {
    const result = await completeContract(actor, input.contractId);
    revalidateContractPages();
    return result;
  },
});

export const cancelContractAction = createAction({
  name: "contracts.cancel",
  schema: cancelContractSchema,
  roles: ["CLIENT", "FREELANCER"],
  permission: "contract.participate",
  requireVerifiedEmail: true,
  successMessage: "Contract cancelled.",
  handler: async (input, { actor }): Promise<ContractChangeResult> => {
    const result = await cancelContract(actor, input);
    revalidateContractPages();
    return result;
  },
});
