import "server-only";
import { Schema, type HydratedDocument } from "mongoose";
import { LIMITS } from "@/lib/domain/limits";
import { SLUG_PATTERN } from "@/lib/slug";
import { registerModel, type TimestampAttrs } from "./_shared";

/**
 * categories: the platform taxonomy (not demo data). Seeded and kept in sync
 * by `pnpm db:init` from src/server/taxonomy-data.ts; admins add more.
 * `icon` is a lucide icon name in kebab-case (src/lib/domain/category-icons.ts).
 *
 * Referential policy: categories are deactivated (`isActive: false`), never
 * deleted, because jobs, profiles and skills reference them.
 */

export interface CategoryAttrs extends TimestampAttrs {
  name: string;
  slug: string;
  description: string;
  icon: string;
  order: number;
  isActive: boolean;
}

export type CategoryDocument = HydratedDocument<CategoryAttrs>;

const categorySchema = new Schema<CategoryAttrs>(
  {
    name: { type: String, required: true, trim: true, maxlength: LIMITS.category.nameMax },
    slug: {
      type: String,
      required: true,
      lowercase: true,
      trim: true,
      maxlength: LIMITS.category.slugMax,
      match: SLUG_PATTERN,
    },
    description: { type: String, default: "", trim: true, maxlength: LIMITS.category.descriptionMax },
    icon: { type: String, required: true, trim: true, maxlength: LIMITS.category.iconMax },
    order: { type: Number, default: 0 },
    isActive: { type: Boolean, default: true },
  },
  { collection: "categories", timestamps: true },
);

categorySchema.index({ slug: 1 }, { unique: true });
categorySchema.index({ isActive: 1, order: 1 });

export const CategoryModel = registerModel<CategoryAttrs>("Category", categorySchema);
