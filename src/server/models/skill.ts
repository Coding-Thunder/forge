import "server-only";
import { Schema, type HydratedDocument, type Types } from "mongoose";
import { LIMITS } from "@/lib/domain/limits";
import { SLUG_PATTERN } from "@/lib/slug";
import { registerModel, type TimestampAttrs } from "./_shared";
import { requiredRef } from "./_fields";

/**
 * skills: platform taxonomy (not demo data), each in one category. Seeded by
 * `pnpm db:init`; admins add more. Slugs are unique across all categories.
 *
 * Referential policy: skills are deactivated (`isActive: false`), never
 * deleted, because jobs, profiles and portfolio projects reference them.
 */

export interface SkillAttrs extends TimestampAttrs {
  name: string;
  slug: string;
  category: Types.ObjectId;
  isActive: boolean;
}

export type SkillDocument = HydratedDocument<SkillAttrs>;

const skillSchema = new Schema<SkillAttrs>(
  {
    name: { type: String, required: true, trim: true, maxlength: LIMITS.skill.nameMax },
    slug: {
      type: String,
      required: true,
      lowercase: true,
      trim: true,
      maxlength: LIMITS.skill.slugMax,
      match: SLUG_PATTERN,
    },
    category: requiredRef("Category"),
    isActive: { type: Boolean, default: true },
  },
  { collection: "skills", timestamps: true },
);

skillSchema.index({ slug: 1 }, { unique: true });
skillSchema.index({ category: 1, name: 1 });

export const SkillModel = registerModel<SkillAttrs>("Skill", skillSchema);
