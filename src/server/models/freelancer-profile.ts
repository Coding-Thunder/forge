import "server-only";
import { Schema, type HydratedDocument, type Types } from "mongoose";
import {
  AVAILABILITY_STATUSES,
  EXPERIENCE_LEVELS,
  LANGUAGE_PROFICIENCIES,
  PROFILE_VISIBILITIES,
  type AvailabilityStatus,
  type ExperienceLevel,
  type LanguageProficiency,
  type ProfileVisibility,
} from "@/lib/domain/enums";
import { LIMITS } from "@/lib/domain/limits";
import { demoFields, registerModel, type DemoAttrs, type TimestampAttrs } from "./_shared";
import {
  counterField,
  locationFields,
  maxItems,
  moneyField,
  optionalRef,
  optionalUrlField,
  ratingAverageField,
  requiredRef,
  wholeNumber,
  type LocationAttrs,
} from "./_fields";

/**
 * freelancerProfiles (demo-capable): one per FREELANCER user. Owner: F3.
 *
 * Created during onboarding and filled in step by step, so content fields
 * start empty (`""`, `null`, `[]`); completeness is tracked on the user
 * (`profileCompletion`). `hourlyRate` is integer paise. `education` and
 * `certifications` years are calendar years. `ratingAvg`, `ratingCount` and
 * `jobsCompleted` are maintained by the reviews and contracts services.
 *
 * Referential policy: removed together with its user; portfolio projects are
 * soft-deleted separately.
 */

export interface ProfileLanguage {
  name: string;
  proficiency: LanguageProficiency;
}

export interface ProfileEducation {
  school: string;
  degree?: string | null;
  from?: number | null;
  to?: number | null;
}

export interface ProfileCertification {
  name: string;
  issuer?: string | null;
  year?: number | null;
}

export interface ProfileLinks {
  website?: string | null;
  github?: string | null;
  linkedin?: string | null;
  portfolio?: string | null;
}

export interface FreelancerProfileAttrs extends DemoAttrs, TimestampAttrs {
  user: Types.ObjectId;
  headline: string;
  bio: string;
  hourlyRate: number;
  primaryCategory: Types.ObjectId | null;
  skills: Types.ObjectId[];
  experienceLevel: ExperienceLevel | null;
  yearsExperience: number;
  location: LocationAttrs;
  languages: ProfileLanguage[];
  availability: AvailabilityStatus;
  education: ProfileEducation[];
  certifications: ProfileCertification[];
  links: ProfileLinks;
  visibility: ProfileVisibility;
  ratingAvg: number;
  ratingCount: number;
  jobsCompleted: number;
}

export type FreelancerProfileDocument = HydratedDocument<FreelancerProfileAttrs>;

const L = LIMITS.freelancerProfile;
const yearField = () => ({ type: Number, default: null, min: L.yearMin, max: L.yearMax, validate: wholeNumber });

const languageSchema = new Schema<ProfileLanguage>(
  {
    name: { type: String, required: true, trim: true, maxlength: L.languageNameMax },
    proficiency: { type: String, enum: LANGUAGE_PROFICIENCIES, required: true },
  },
  { _id: false },
);

const educationSchema = new Schema<ProfileEducation>(
  {
    school: { type: String, required: true, trim: true, maxlength: L.schoolMax },
    degree: { type: String, default: null, trim: true, maxlength: L.degreeMax },
    from: yearField(),
    to: yearField(),
  },
  { _id: false },
);

const certificationSchema = new Schema<ProfileCertification>(
  {
    name: { type: String, required: true, trim: true, maxlength: L.certificationNameMax },
    issuer: { type: String, default: null, trim: true, maxlength: L.issuerMax },
    year: yearField(),
  },
  { _id: false },
);

const freelancerProfileSchema = new Schema<FreelancerProfileAttrs>(
  {
    user: requiredRef("User"),
    headline: { type: String, default: "", trim: true, maxlength: L.headlineMax },
    bio: { type: String, default: "", trim: true, maxlength: L.bioMax },
    hourlyRate: moneyField({ required: false, default: 0 }),
    primaryCategory: optionalRef("Category"),
    skills: {
      type: [{ type: Schema.Types.ObjectId, ref: "Skill" }],
      default: [],
      validate: maxItems(L.skillsMax),
    },
    experienceLevel: { type: String, enum: EXPERIENCE_LEVELS, default: null },
    yearsExperience: { type: Number, default: 0, min: 0, max: L.yearsExperienceMax, validate: wholeNumber },
    location: locationFields(),
    languages: { type: [languageSchema], default: [], validate: maxItems(L.languagesMax) },
    availability: { type: String, enum: AVAILABILITY_STATUSES, default: "AVAILABLE" },
    education: { type: [educationSchema], default: [], validate: maxItems(L.educationMax) },
    certifications: { type: [certificationSchema], default: [], validate: maxItems(L.certificationsMax) },
    links: {
      website: optionalUrlField(),
      github: optionalUrlField(),
      linkedin: optionalUrlField(),
      portfolio: optionalUrlField(),
    },
    visibility: { type: String, enum: PROFILE_VISIBILITIES, default: "PUBLIC" },
    ratingAvg: ratingAverageField(),
    ratingCount: counterField(),
    jobsCompleted: counterField(),
    ...demoFields,
  },
  { collection: "freelancerProfiles", timestamps: true },
);

freelancerProfileSchema.index({ user: 1 }, { unique: true });
freelancerProfileSchema.index(
  { headline: "text", bio: "text" },
  { weights: { headline: 5, bio: 1 }, name: "freelancer_profile_text" },
);
freelancerProfileSchema.index({ skills: 1 });
freelancerProfileSchema.index({ primaryCategory: 1, ratingAvg: -1 });
freelancerProfileSchema.index({ visibility: 1, isDemo: 1 });

export const FreelancerProfileModel = registerModel<FreelancerProfileAttrs>("FreelancerProfile", freelancerProfileSchema);
