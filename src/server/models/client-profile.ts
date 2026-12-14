import "server-only";
import { Schema, type HydratedDocument, type Types } from "mongoose";
import {
  COMPANY_SIZES,
  EXPERIENCE_LEVELS,
  type CompanySize,
  type ExperienceLevel,
} from "@/lib/domain/enums";
import { LIMITS } from "@/lib/domain/limits";
import { demoFields, registerModel, type DemoAttrs, type TimestampAttrs } from "./_shared";
import {
  counterField,
  locationFields,
  maxItems,
  moneyField,
  optionalUrlField,
  ratingAverageField,
  requiredRef,
  type LocationAttrs,
} from "./_fields";

/**
 * clientProfiles (demo-capable): one per CLIENT user. Owner: F3.
 *
 * `logo` is a public file URL. `hiringPreferences.typicalBudget` is in paise.
 * `ratingAvg`/`ratingCount` come from freelancer reviews; `jobsPosted` and
 * `hires` are maintained by the jobs and contracts services.
 *
 * Referential policy: removed together with its user.
 */

export interface ClientBudgetRange {
  minMinor: number;
  maxMinor: number;
}

export interface ClientHiringPreferences {
  categories: Types.ObjectId[];
  typicalBudget?: ClientBudgetRange | null;
  preferredExperience?: ExperienceLevel | null;
}

export interface ClientProfileAttrs extends DemoAttrs, TimestampAttrs {
  user: Types.ObjectId;
  companyName: string;
  companySize: CompanySize;
  industry?: string | null;
  website?: string | null;
  description?: string | null;
  location: LocationAttrs;
  logo?: string | null;
  hiringPreferences: ClientHiringPreferences;
  ratingAvg: number;
  ratingCount: number;
  jobsPosted: number;
  hires: number;
}

export type ClientProfileDocument = HydratedDocument<ClientProfileAttrs>;

const L = LIMITS.clientProfile;

const budgetRangeSchema = new Schema<ClientBudgetRange>(
  { minMinor: moneyField(), maxMinor: moneyField() },
  { _id: false },
);

budgetRangeSchema.pre("validate", function checkRange() {
  if (this.minMinor > this.maxMinor) {
    this.invalidate("maxMinor", "The maximum must be at least the minimum.", this.maxMinor);
  }
});

const clientProfileSchema = new Schema<ClientProfileAttrs>(
  {
    user: requiredRef("User"),
    companyName: { type: String, default: "", trim: true, maxlength: L.companyNameMax },
    companySize: { type: String, enum: COMPANY_SIZES, default: "SOLO" },
    industry: { type: String, default: null, trim: true, maxlength: L.industryMax },
    website: optionalUrlField(),
    description: { type: String, default: null, trim: true, maxlength: L.descriptionMax },
    location: locationFields(),
    logo: { type: String, default: null, maxlength: LIMITS.url.max },
    hiringPreferences: {
      categories: {
        type: [{ type: Schema.Types.ObjectId, ref: "Category" }],
        default: [],
        validate: maxItems(L.preferredCategoriesMax),
      },
      typicalBudget: { type: budgetRangeSchema, default: null },
      preferredExperience: { type: String, enum: EXPERIENCE_LEVELS, default: null },
    },
    ratingAvg: ratingAverageField(),
    ratingCount: counterField(),
    jobsPosted: counterField(),
    hires: counterField(),
    ...demoFields,
  },
  { collection: "clientProfiles", timestamps: true },
);

clientProfileSchema.index({ user: 1 }, { unique: true });

export const ClientProfileModel = registerModel<ClientProfileAttrs>("ClientProfile", clientProfileSchema);
