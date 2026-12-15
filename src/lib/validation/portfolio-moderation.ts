import { z } from "zod";
import { LIMITS } from "@/lib/domain/limits";
import { ADMIN_REASON_MIN } from "@/lib/validation/admin";
import { objectIdSchema, trimmedString } from "@/lib/validation/common";

/**
 * Staff portfolio moderation (F8, docs/ARCHITECTURE.md §17), shared by the
 * admin user page and its server action. The same shape as the review
 * moderation schema in `./admin`. Isomorphic.
 */

export const PORTFOLIO_MODERATION_ACTIONS = ["REMOVE", "RESTORE"] as const;
export type PortfolioModerationAction = (typeof PORTFOLIO_MODERATION_ACTIONS)[number];

export const moderatePortfolioProjectSchema = z.object({
  projectId: objectIdSchema,
  action: z.enum(PORTFOLIO_MODERATION_ACTIONS, "Choose a moderation action."),
  reason: trimmedString(ADMIN_REASON_MIN, LIMITS.job.moderationReasonMax),
});
