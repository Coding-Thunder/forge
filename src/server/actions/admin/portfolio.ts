"use server";

import { revalidatePath } from "next/cache";
import { moderatePortfolioProjectSchema } from "@/lib/validation/portfolio-moderation";
import { createAction } from "@/server/actions/_lib/action";
import { moderatePortfolioProject, type ModeratePortfolioProjectResult } from "@/server/services/admin/portfolio";

/**
 * Portfolio moderation (F8, §17): remove or restore a freelancer's portfolio
 * project with a reason (audited; a real freelancer is told, a sample one is
 * not).
 */

function successMessage(data: ModeratePortfolioProjectResult): string {
  if (!data.removed) return "Project restored.";
  return data.isDemo
    ? "Sample project removed. It no longer appears on the profile."
    : "Project removed. It no longer appears on the profile and the freelancer was told why.";
}

export const moderatePortfolioProjectAction = createAction({
  name: "admin.moderate_portfolio_project",
  schema: moderatePortfolioProjectSchema,
  permission: "admin.reports.manage",
  rateLimit: { limit: 60, windowSec: 600 },
  successMessage,
  handler: async (input, { actor }): Promise<ModeratePortfolioProjectResult> => {
    const result = await moderatePortfolioProject(actor, input);
    revalidatePath(`/admin/users/${result.freelancerId}`);
    revalidatePath("/freelancers", "layout");
    revalidatePath("/dashboard/portfolio");
    return result;
  },
});
