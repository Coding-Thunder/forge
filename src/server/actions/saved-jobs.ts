"use server";

import { revalidatePath } from "next/cache";
import { savedJobInputSchema } from "@/lib/validation/marketplace";
import { saveJob, unsaveJob } from "@/server/services/marketplace/saved-jobs";
import { createAction } from "./_lib/action";

/**
 * Saved-job actions (docs/ARCHITECTURE.md §14, §24). Freelancers with a
 * membership only (the Payment Shield's default, §18); the service checks
 * the job's state, its visibility and the demo realm rule.
 */

const SAVED_JOBS_RATE_LIMIT = { limit: 300, windowSec: 3600 };

function revalidateSavedJobPages(): void {
  revalidatePath("/dashboard/saved-jobs");
  revalidatePath("/dashboard/jobs");
}

export const saveJobAction = createAction({
  name: "saved_jobs.save",
  schema: savedJobInputSchema,
  roles: ["FREELANCER"],
  permission: "saved_jobs.manage",
  rateLimit: SAVED_JOBS_RATE_LIMIT,
  successMessage: "Job saved.",
  handler: async (input, { actor }): Promise<{ saved: boolean }> => {
    const result = await saveJob(actor, input.jobId);
    revalidateSavedJobPages();
    return result;
  },
});

export const unsaveJobAction = createAction({
  name: "saved_jobs.unsave",
  schema: savedJobInputSchema,
  roles: ["FREELANCER"],
  permission: "saved_jobs.manage",
  rateLimit: SAVED_JOBS_RATE_LIMIT,
  successMessage: "Removed from saved jobs.",
  handler: async (input, { actor }): Promise<{ saved: boolean }> => {
    const result = await unsaveJob(actor, input.jobId);
    revalidateSavedJobPages();
    return result;
  },
});
