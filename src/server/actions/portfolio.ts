"use server";

import { revalidatePath } from "next/cache";
import {
  createPortfolioProjectSchema,
  deletePortfolioProjectSchema,
  updatePortfolioProjectSchema,
} from "@/lib/validation/portfolio";
import { createPortfolioProject, deletePortfolioProject, updatePortfolioProject } from "@/server/services/portfolio/service";
import { createAction } from "./_lib/action";

/**
 * Portfolio actions (F3). Membership-exempt (§18) and usable during
 * onboarding (step 7 adds projects inline).
 */

const PORTFOLIO_RATE_LIMIT = { limit: 60, windowSec: 3600 };

function refreshPortfolio(): void {
  revalidatePath("/dashboard/portfolio");
  revalidatePath("/dashboard/profile");
  revalidatePath("/onboarding");
}

export const createPortfolioProjectAction = createAction({
  name: "portfolio.create",
  schema: createPortfolioProjectSchema,
  roles: ["FREELANCER"],
  allowIncompleteOnboarding: true,
  membership: "exempt",
  rateLimit: PORTFOLIO_RATE_LIMIT,
  successMessage: "Project added",
  handler: async (input, { actor }) => {
    const result = await createPortfolioProject(actor, input);
    refreshPortfolio();
    return result;
  },
});

export const updatePortfolioProjectAction = createAction({
  name: "portfolio.update",
  schema: updatePortfolioProjectSchema,
  roles: ["FREELANCER"],
  allowIncompleteOnboarding: true,
  membership: "exempt",
  rateLimit: PORTFOLIO_RATE_LIMIT,
  successMessage: "Project saved",
  handler: async (input, { actor }) => {
    const result = await updatePortfolioProject(actor, input);
    refreshPortfolio();
    return result;
  },
});

export const deletePortfolioProjectAction = createAction({
  name: "portfolio.delete",
  schema: deletePortfolioProjectSchema,
  roles: ["FREELANCER"],
  allowIncompleteOnboarding: true,
  membership: "exempt",
  rateLimit: PORTFOLIO_RATE_LIMIT,
  successMessage: "Project deleted",
  handler: async (input, { actor }) => {
    const result = await deletePortfolioProject(actor, input.projectId);
    refreshPortfolio();
    return result;
  },
});
