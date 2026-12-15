import "server-only";
import { Schema, type HydratedDocument, type Types } from "mongoose";
import { LIMITS } from "@/lib/domain/limits";
import {
  demoFields,
  fileRefSchema,
  registerModel,
  softDeleteFields,
  type DemoAttrs,
  type FileRefAttrs,
  type SoftDeleteAttrs,
  type TimestampAttrs,
} from "./_shared";
import { maxItems, optionalRef, optionalUrlField, requiredRef } from "./_fields";

/**
 * portfolioProjects (demo-capable, soft-deleted): work samples shown on a
 * freelancer's public profile and attachable to proposals. Owner: F3.
 *
 * Referential policy: soft-deleted (`deletedAt`); proposals that referenced a
 * deleted project simply stop showing it. `moderation` is set while the FORGE
 * team keeps the project removed (admin portfolio moderation, §17) and cleared
 * when they restore it; a project its owner deleted has none.
 */

export interface PortfolioModerationAttrs {
  reason: string;
  by: Types.ObjectId;
  at: Date;
}

export interface PortfolioProjectAttrs extends DemoAttrs, SoftDeleteAttrs, TimestampAttrs {
  freelancer: Types.ObjectId;
  title: string;
  description: string;
  category?: Types.ObjectId | null;
  skills: Types.ObjectId[];
  images: FileRefAttrs[];
  link?: string | null;
  completedAt?: Date | null;
  moderation?: PortfolioModerationAttrs | null;
}

export type PortfolioProjectDocument = HydratedDocument<PortfolioProjectAttrs>;

const L = LIMITS.portfolio;

const portfolioProjectSchema = new Schema<PortfolioProjectAttrs>(
  {
    freelancer: requiredRef("User"),
    title: { type: String, required: true, trim: true, maxlength: L.titleMax },
    description: { type: String, default: "", trim: true, maxlength: L.descriptionMax },
    category: optionalRef("Category"),
    skills: {
      type: [{ type: Schema.Types.ObjectId, ref: "Skill" }],
      default: [],
      validate: maxItems(L.skillsMax),
    },
    images: { type: [fileRefSchema], default: [], validate: maxItems(L.imagesMax) },
    link: optionalUrlField(),
    completedAt: { type: Date, default: null },
    moderation: {
      type: new Schema<PortfolioModerationAttrs>(
        {
          reason: { type: String, required: true, trim: true, maxlength: LIMITS.job.moderationReasonMax },
          by: requiredRef("User"),
          at: { type: Date, required: true },
        },
        { _id: false },
      ),
      default: null,
    },
    ...demoFields,
    ...softDeleteFields,
  },
  { collection: "portfolioProjects", timestamps: true },
);

portfolioProjectSchema.index({ freelancer: 1, createdAt: -1 });

export const PortfolioProjectModel = registerModel<PortfolioProjectAttrs>("PortfolioProject", portfolioProjectSchema);
