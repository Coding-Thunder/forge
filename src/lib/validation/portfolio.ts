import { z } from "zod";
import { LIMITS } from "@/lib/domain/limits";
import { objectIdSchema, optionalHttpUrlSchema, trimmedString } from "@/lib/validation/common";
import { idListSchema, optionalIdSchema } from "@/lib/validation/profile";

/**
 * Portfolio project schemas (F3), shared by the portfolio page, the
 * onboarding portfolio step and their server actions. Isomorphic.
 */

const P = LIMITS.portfolio;

/** Most projects one freelancer can keep (deleted projects do not count). */
export const PORTFOLIO_MAX_PROJECTS = 30;
/** Projects the onboarding wizard offers to add inline. */
export const ONBOARDING_PORTFOLIO_PROJECTS = 3;
export const PORTFOLIO_TITLE_MIN = 3;

const DATE_INPUT = /^\d{4}-\d{2}-\d{2}$/;

/** "YYYY-MM-DD" (India) → Date at midnight IST; empty → null; never in the future. */
export const completionDateSchema = z
  .string()
  .trim()
  .nullish()
  .transform((value, ctx) => {
    if (!value) return null;
    if (!DATE_INPUT.test(value)) {
      ctx.addIssue({ code: "custom", message: "Enter a date like 2026-03-31." });
      return z.NEVER;
    }
    const date = new Date(`${value}T00:00:00+05:30`);
    if (Number.isNaN(date.getTime())) {
      ctx.addIssue({ code: "custom", message: "Enter a valid date." });
      return z.NEVER;
    }
    if (date.getTime() > Date.now()) {
      ctx.addIssue({ code: "custom", message: "The completion date cannot be in the future." });
      return z.NEVER;
    }
    return date;
  });

const projectFields = {
  title: trimmedString(PORTFOLIO_TITLE_MIN, P.titleMax),
  description: z.string().trim().max(P.descriptionMax, `Use at most ${P.descriptionMax.toLocaleString("en-IN")} characters.`),
  categoryId: optionalIdSchema,
  skillIds: idListSchema({ max: P.skillsMax, maxMessage: `Choose at most ${P.skillsMax} skills.` }),
  imageFileIds: idListSchema({ max: P.imagesMax, maxMessage: `Add at most ${P.imagesMax} images.` }),
  link: optionalHttpUrlSchema,
  completedAt: completionDateSchema,
};

export const createPortfolioProjectSchema = z.object(projectFields);
export type PortfolioProjectInput = z.input<typeof createPortfolioProjectSchema>;
export type PortfolioProjectValues = z.output<typeof createPortfolioProjectSchema>;

export const updatePortfolioProjectSchema = z.object({ projectId: objectIdSchema, ...projectFields });
export type UpdatePortfolioProjectInput = z.input<typeof updatePortfolioProjectSchema>;
export type UpdatePortfolioProjectValues = z.output<typeof updatePortfolioProjectSchema>;

export const deletePortfolioProjectSchema = z.object({ projectId: objectIdSchema });
export type DeletePortfolioProjectInput = z.input<typeof deletePortfolioProjectSchema>;
