"use server";

import { revalidatePath } from "next/cache";
import { moderateJobSchema } from "@/lib/validation/admin";
import { createAction } from "@/server/actions/_lib/action";
import { moderateJob, type ModerateJobResult } from "@/server/services/admin/jobs";

/** Job moderation (F8): flag, remove or restore with a reason (audited; removal tells the client). */

const MODERATION_MESSAGES = {
  FLAGGED: "Job flagged for review.",
  REMOVED: "Job removed. It no longer appears in search and the client was told why.",
  OK: "Job restored.",
} as const;

export const moderateJobAction = createAction({
  name: "admin.moderate_job",
  schema: moderateJobSchema,
  permission: "admin.jobs.moderate",
  rateLimit: { limit: 60, windowSec: 600 },
  successMessage: (data: ModerateJobResult) => MODERATION_MESSAGES[data.moderationStatus],
  handler: async (input, { actor }): Promise<ModerateJobResult> => {
    const result = await moderateJob(actor, input);
    revalidatePath("/admin/jobs");
    revalidatePath("/admin/reports");
    revalidatePath("/jobs");
    revalidatePath(`/jobs/${result.slug}`);
    return result;
  },
});
