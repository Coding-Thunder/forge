"use server";

import { revalidatePath } from "next/cache";
import { createReviewSchema } from "@/lib/validation/reviews";
import { createReview } from "@/server/services/reviews/service";
import { createAction } from "./_lib/action";

/**
 * Review actions (F5): each party of a completed contract reviews the other
 * once. Membership is required (Payment Shield default); the service checks
 * the party, the contract status and the review window.
 */

export const createReviewAction = createAction({
  name: "reviews.create",
  schema: createReviewSchema,
  roles: ["CLIENT", "FREELANCER"],
  permission: "review.create",
  requireVerifiedEmail: true,
  successMessage: "Review published.",
  handler: async (input, { actor }): Promise<{ reviewId: string; contractId: string }> => {
    const result = await createReview(actor, input);
    revalidatePath(`/client/contracts/${result.contractId}`);
    revalidatePath(`/dashboard/projects/${result.contractId}`);
    revalidatePath("/client/contracts");
    revalidatePath("/dashboard/projects");
    revalidatePath("/freelancers/[username]", "page");
    return result;
  },
});
