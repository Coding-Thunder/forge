"use server";

import { revalidatePath } from "next/cache";
import { moderateReviewSchema } from "@/lib/validation/admin";
import { createAction } from "@/server/actions/_lib/action";
import { moderateReview, type ModerateReviewResult } from "@/server/services/admin/reviews";

/** Review moderation (F8): remove or restore a review with a reason (audited; the reviewer is told; ratings are recomputed). */
export const moderateReviewAction = createAction({
  name: "admin.moderate_review",
  schema: moderateReviewSchema,
  permission: "admin.reports.manage",
  rateLimit: { limit: 60, windowSec: 600 },
  successMessage: (data: ModerateReviewResult) =>
    data.removed
      ? "Review removed. It no longer appears on profiles or the contract, and the rating was recalculated."
      : "Review restored.",
  handler: async (input, { actor }): Promise<ModerateReviewResult> => {
    const result = await moderateReview(actor, input);
    revalidatePath("/admin/reports");
    revalidatePath(`/admin/users/${result.reviewerId}`);
    revalidatePath(`/admin/users/${result.revieweeId}`);
    revalidatePath("/freelancers", "layout");
    revalidatePath(`/client/contracts/${result.contractId}`);
    revalidatePath(`/dashboard/projects/${result.contractId}`);
    return result;
  },
});
