import { z } from "zod";
import {
  AVAILABILITY_STATUSES,
  COMPANY_SIZES,
  EXPERIENCE_LEVELS,
  LANGUAGE_PROFICIENCIES,
  PROFILE_VISIBILITIES,
  type CompanySize,
} from "@/lib/domain/enums";
import { LIMITS } from "@/lib/domain/limits";
import { moneyRupees } from "@/lib/money";
import { objectIdSchema, optionalHttpUrlSchema, optionalTrimmedString, trimmedString } from "@/lib/validation/common";

/**
 * Profile schemas (F3), shared by the onboarding steps, the profile editor,
 * the client settings and their server actions. Isomorphic.
 *
 * Forms validate with these schemas and send their raw values to the action,
 * which parses them again: transforms (rupees → paise, "" → null) run once,
 * on the server.
 */

const FP = LIMITS.freelancerProfile;
const CP = LIMITS.clientProfile;

// Reference lists -------------------------------------------------------------

/** Countries offered in location fields (English short names). */
export const COUNTRIES: readonly string[] = [
  "Afghanistan", "Albania", "Algeria", "Andorra", "Angola", "Antigua and Barbuda", "Argentina", "Armenia", "Australia",
  "Austria", "Azerbaijan", "Bahamas", "Bahrain", "Bangladesh", "Barbados", "Belarus", "Belgium", "Belize", "Benin",
  "Bhutan", "Bolivia", "Bosnia and Herzegovina", "Botswana", "Brazil", "Brunei", "Bulgaria", "Burkina Faso", "Burundi",
  "Cabo Verde", "Cambodia", "Cameroon", "Canada", "Central African Republic", "Chad", "Chile", "China", "Colombia",
  "Comoros", "Congo", "Costa Rica", "Côte d'Ivoire", "Croatia", "Cuba", "Cyprus", "Czechia",
  "Democratic Republic of the Congo", "Denmark", "Djibouti", "Dominica", "Dominican Republic", "Ecuador", "Egypt",
  "El Salvador", "Equatorial Guinea", "Eritrea", "Estonia", "Eswatini", "Ethiopia", "Fiji", "Finland", "France",
  "Gabon", "Gambia", "Georgia", "Germany", "Ghana", "Greece", "Grenada", "Guatemala", "Guinea", "Guinea-Bissau",
  "Guyana", "Haiti", "Honduras", "Hong Kong", "Hungary", "Iceland", "India", "Indonesia", "Iran", "Iraq", "Ireland",
  "Israel", "Italy", "Jamaica", "Japan", "Jordan", "Kazakhstan", "Kenya", "Kiribati", "Kosovo", "Kuwait", "Kyrgyzstan",
  "Laos", "Latvia", "Lebanon", "Lesotho", "Liberia", "Libya", "Liechtenstein", "Lithuania", "Luxembourg", "Madagascar",
  "Malawi", "Malaysia", "Maldives", "Mali", "Malta", "Marshall Islands", "Mauritania", "Mauritius", "Mexico",
  "Micronesia", "Moldova", "Monaco", "Mongolia", "Montenegro", "Morocco", "Mozambique", "Myanmar", "Namibia", "Nauru",
  "Nepal", "Netherlands", "New Zealand", "Nicaragua", "Niger", "Nigeria", "North Korea", "North Macedonia", "Norway",
  "Oman", "Pakistan", "Palau", "Palestine", "Panama", "Papua New Guinea", "Paraguay", "Peru", "Philippines", "Poland",
  "Portugal", "Qatar", "Romania", "Russia", "Rwanda", "Saint Kitts and Nevis", "Saint Lucia",
  "Saint Vincent and the Grenadines", "Samoa", "San Marino", "São Tomé and Príncipe", "Saudi Arabia", "Senegal",
  "Serbia", "Seychelles", "Sierra Leone", "Singapore", "Slovakia", "Slovenia", "Solomon Islands", "Somalia",
  "South Africa", "South Korea", "South Sudan", "Spain", "Sri Lanka", "Sudan", "Suriname", "Sweden", "Switzerland",
  "Syria", "Taiwan", "Tajikistan", "Tanzania", "Thailand", "Timor-Leste", "Togo", "Tonga", "Trinidad and Tobago",
  "Tunisia", "Türkiye", "Turkmenistan", "Tuvalu", "Uganda", "Ukraine", "United Arab Emirates", "United Kingdom",
  "United States", "Uruguay", "Uzbekistan", "Vanuatu", "Vatican City", "Venezuela", "Vietnam", "Yemen", "Zambia",
  "Zimbabwe",
];

const COUNTRY_SET = new Set(COUNTRIES);

export function isKnownCountry(value: string): boolean {
  return COUNTRY_SET.has(value);
}

/** The country preselected for new profiles (FORGE prices and pays in rupees). */
export const DEFAULT_COUNTRY = "India";

/** Languages offered in the language picker; the server accepts any name of 2 to 60 characters. */
export const LANGUAGE_OPTIONS: readonly string[] = [
  "English", "Hindi", "Bengali", "Telugu", "Marathi", "Tamil", "Urdu", "Gujarati", "Kannada", "Odia", "Malayalam",
  "Punjabi", "Assamese", "Maithili", "Konkani", "Nepali", "Sindhi", "Kashmiri", "Dogri", "Manipuri", "Bodo",
  "Santali", "Sanskrit", "Tulu", "Bhojpuri", "Arabic", "Bahasa Indonesia", "Bahasa Malaysia", "Burmese", "Cantonese",
  "Czech", "Danish", "Dutch", "Filipino", "Finnish", "French", "German", "Greek", "Hebrew", "Hungarian", "Italian",
  "Japanese", "Korean", "Mandarin Chinese", "Norwegian", "Persian", "Polish", "Portuguese", "Romanian", "Russian",
  "Sinhala", "Spanish", "Swahili", "Swedish", "Thai", "Turkish", "Ukrainian", "Vietnamese",
];

// Field schemas -------------------------------------------------------------------

export const FULL_NAME_MIN = 2;

export const fullNameSchema = z
  .string()
  .trim()
  .min(FULL_NAME_MIN, "Enter your full name.")
  .max(LIMITS.personName.max, `Use at most ${LIMITS.personName.max} characters.`);

export const countrySchema = z
  .string()
  .trim()
  .min(1, "Choose your country.")
  .max(LIMITS.location.countryMax, "Choose a country from the list.")
  .refine(isKnownCountry, "Choose a country from the list.");

export const citySchema = optionalTrimmedString(LIMITS.location.cityMax);

export const languageEntrySchema = z.object({
  name: trimmedString(2, FP.languageNameMax),
  proficiency: z.enum(LANGUAGE_PROFICIENCIES, { error: "Choose how well you speak it." }),
});

/** Languages without duplicates (compared case-insensitively). */
export const languagesSchema = z
  .array(languageEntrySchema)
  .max(FP.languagesMax, `Add at most ${FP.languagesMax} languages.`)
  .superRefine((languages, ctx) => {
    const seen = new Set<string>();
    languages.forEach((language, index) => {
      const key = language.name.trim().toLowerCase();
      if (seen.has(key)) ctx.addIssue({ code: "custom", path: [index, "name"], message: "This language is already listed." });
      seen.add(key);
    });
  });

export const HEADLINE_MIN = 10;
export const BIO_MIN = 100;

export const headlineSchema = trimmedString(HEADLINE_MIN, FP.headlineMax);
export const bioSchema = trimmedString(BIO_MIN, FP.bioMax);

/** Hourly rates in rupees accepted on profiles. */
export const HOURLY_RATE_MIN_RUPEES = 100;
export const HOURLY_RATE_MAX_RUPEES = 1_00_000;
export const hourlyRateSchema = moneyRupees({ min: HOURLY_RATE_MIN_RUPEES, max: HOURLY_RATE_MAX_RUPEES });

/** Whole number typed in a text field (or sent as a number) within [min, max]. */
export function wholeNumberInput(min: number, max: number, messages: { required: string; range: string }) {
  return z.union([z.string(), z.number()]).transform((value, ctx) => {
    const text = typeof value === "number" ? String(value) : value.trim();
    if (text === "") {
      ctx.addIssue({ code: "custom", message: messages.required });
      return z.NEVER;
    }
    if (!/^\d+$/.test(text)) {
      ctx.addIssue({ code: "custom", message: messages.range });
      return z.NEVER;
    }
    const number = Number(text);
    if (number < min || number > max) {
      ctx.addIssue({ code: "custom", message: messages.range });
      return z.NEVER;
    }
    return number;
  });
}

export const yearsExperienceSchema = wholeNumberInput(0, FP.yearsExperienceMax, {
  required: "Enter your years of experience (0 is fine).",
  range: `Enter a whole number from 0 to ${FP.yearsExperienceMax}.`,
});

/** Optional calendar year ("" or null when empty). */
export function optionalYearSchema(maxYear: number) {
  return z
    .union([z.string(), z.number()])
    .nullish()
    .transform((value, ctx) => {
      if (value === null || value === undefined) return null;
      const text = typeof value === "number" ? String(value) : value.trim();
      if (text === "") return null;
      const year = /^\d{4}$/.test(text) ? Number(text) : Number.NaN;
      if (!Number.isInteger(year) || year < FP.yearMin || year > maxYear) {
        ctx.addIssue({ code: "custom", message: `Enter a year from ${FP.yearMin} to ${maxYear}.` });
        return z.NEVER;
      }
      return year;
    });
}

const thisYear = () => new Date().getUTCFullYear();

export const experienceLevelSchema = z.enum(EXPERIENCE_LEVELS, { error: "Choose your experience level." });
export const availabilitySchema = z.enum(AVAILABILITY_STATUSES, { error: "Choose your availability." });
export const visibilitySchema = z.enum(PROFILE_VISIBILITIES, { error: "Choose who can see your profile." });
export const companySizeSchema = z.enum(COMPANY_SIZES, { error: "Choose the size of your company." });

/** Ids without duplicates, in the order given. */
export function idListSchema(options: { min?: number; max: number; minMessage?: string; maxMessage: string }) {
  const base = z.array(objectIdSchema).max(options.max, options.maxMessage);
  const withMin = options.min ? base.min(options.min, options.minMessage ?? "Choose at least one.") : base;
  return withMin.transform((ids) => [...new Set(ids)]);
}

export const PROFILE_SKILLS_MIN = 1;

export const profileSkillIdsSchema = idListSchema({
  min: PROFILE_SKILLS_MIN,
  max: FP.skillsMax,
  minMessage: "Choose at least one skill.",
  maxMessage: `Choose at most ${FP.skillsMax} skills.`,
});

export const educationEntrySchema = z
  .object({
    school: trimmedString(2, FP.schoolMax),
    degree: optionalTrimmedString(FP.degreeMax),
    from: optionalYearSchema(thisYear()),
    to: optionalYearSchema(thisYear() + 10),
  })
  .superRefine((entry, ctx) => {
    if (entry.from !== null && entry.to !== null && entry.from > entry.to) {
      ctx.addIssue({ code: "custom", path: ["to"], message: "The end year must be after the start year." });
    }
  });

export const certificationEntrySchema = z.object({
  name: trimmedString(2, FP.certificationNameMax),
  issuer: optionalTrimmedString(FP.issuerMax),
  year: optionalYearSchema(thisYear()),
});

export const profileLinksSchema = z.object({
  website: optionalHttpUrlSchema,
  github: optionalHttpUrlSchema,
  linkedin: optionalHttpUrlSchema,
  portfolio: optionalHttpUrlSchema,
});

/** Optional rupee amount: empty → null, otherwise paise. */
export function optionalRupees(options: { min?: number; max?: number } = {}) {
  const amount = moneyRupees(options);
  return z
    .union([z.string(), z.number()])
    .nullish()
    .transform((value, ctx) => {
      if (value === null || value === undefined || (typeof value === "string" && value.trim() === "")) return null;
      const parsed = amount.safeParse(value);
      if (!parsed.success) {
        for (const issue of parsed.error.issues) ctx.addIssue({ code: "custom", message: issue.message });
        return z.NEVER;
      }
      return parsed.data;
    });
}

/** Select value for "no preference" (Radix Select items cannot use ""). */
export const ANY_OPTION = "ANY";
export const EXPERIENCE_PREFERENCE_OPTIONS = [ANY_OPTION, ...EXPERIENCE_LEVELS] as const;

// Freelancer profile editor sections (/dashboard/profile) ------------------------------

export const freelancerAboutSchema = z.object({
  section: z.literal("about"),
  headline: headlineSchema,
  bio: bioSchema,
  country: countrySchema,
  city: citySchema,
});

/** A required id picked in a select or combobox ("" until something is chosen). */
export function requiredIdSchema(message: string) {
  return z.string().trim().min(1, message).pipe(objectIdSchema);
}

/** An optional id picked in a combobox: "" (or null) becomes null. */
export const optionalIdSchema = z
  .union([objectIdSchema, z.literal(""), z.null()])
  .optional()
  .transform((value) => (value ? value : null));

export const freelancerSkillsSchema = z.object({
  section: z.literal("skills"),
  primaryCategoryId: requiredIdSchema("Choose your main category."),
  skillIds: profileSkillIdsSchema,
  hourlyRate: hourlyRateSchema,
  availability: availabilitySchema,
});

export const freelancerExperienceSchema = z.object({
  section: z.literal("experience"),
  experienceLevel: experienceLevelSchema,
  yearsExperience: yearsExperienceSchema,
});

export const freelancerEducationSchema = z.object({
  section: z.literal("education"),
  education: z.array(educationEntrySchema).max(FP.educationMax, `Add at most ${FP.educationMax} entries.`),
});

export const freelancerCertificationsSchema = z.object({
  section: z.literal("certifications"),
  certifications: z.array(certificationEntrySchema).max(FP.certificationsMax, `Add at most ${FP.certificationsMax} certifications.`),
});

export const freelancerLanguagesSchema = z.object({
  section: z.literal("languages"),
  languages: languagesSchema.refine((languages) => languages.length > 0, "Add at least one language."),
});

export const freelancerLinksSchema = z.object({
  section: z.literal("links"),
  links: profileLinksSchema,
});

export const freelancerVisibilitySchema = z.object({
  section: z.literal("visibility"),
  visibility: visibilitySchema,
});

/** One section of the freelancer profile per save. */
export const updateFreelancerProfileSchema = z.discriminatedUnion("section", [
  freelancerAboutSchema,
  freelancerSkillsSchema,
  freelancerExperienceSchema,
  freelancerEducationSchema,
  freelancerCertificationsSchema,
  freelancerLanguagesSchema,
  freelancerLinksSchema,
  freelancerVisibilitySchema,
]);
export type UpdateFreelancerProfileInput = z.input<typeof updateFreelancerProfileSchema>;
export type UpdateFreelancerProfile = z.output<typeof updateFreelancerProfileSchema>;
export type FreelancerProfileSection = UpdateFreelancerProfile["section"];

// Client profile ------------------------------------------------------------------------

/** Company name stored for clients who hire as individuals. */
export const INDIVIDUAL_COMPANY_NAME = "Individual";

const companyFields = {
  isIndividual: z.boolean(),
  companyName: z.string().trim().max(CP.companyNameMax, `Use at most ${CP.companyNameMax} characters.`),
  companySize: companySizeSchema,
  industry: optionalTrimmedString(CP.industryMax),
  website: optionalHttpUrlSchema,
  description: optionalTrimmedString(CP.descriptionMax),
};

function checkCompanyName(value: { isIndividual: boolean; companyName: string }, ctx: z.RefinementCtx): void {
  if (!value.isIndividual && value.companyName.length < 2) {
    ctx.addIssue({ code: "custom", path: ["companyName"], message: "Enter your company name, or choose that you hire as an individual." });
  }
}

/** Individuals are stored as company "Individual" with size "Just me". */
function companyIdentity(value: { isIndividual: boolean; companyName: string; companySize: CompanySize }): {
  companyName: string;
  companySize: CompanySize;
} {
  return value.isIndividual
    ? { companyName: INDIVIDUAL_COMPANY_NAME, companySize: "SOLO" }
    : { companyName: value.companyName, companySize: value.companySize };
}

/** Onboarding step 5: company details. */
export const companyDetailsSchema = z
  .object(companyFields)
  .superRefine(checkCompanyName)
  .transform((value) => ({ ...value, ...companyIdentity(value) }));
export type CompanyDetailsInput = z.input<typeof companyDetailsSchema>;
export type CompanyDetails = z.output<typeof companyDetailsSchema>;

/** Client settings: company details plus location. */
export const updateCompanyProfileSchema = z
  .object({ ...companyFields, country: countrySchema, city: citySchema })
  .superRefine(checkCompanyName)
  .transform((value) => ({ ...value, ...companyIdentity(value) }));
export type UpdateCompanyProfileInput = z.input<typeof updateCompanyProfileSchema>;
export type UpdateCompanyProfile = z.output<typeof updateCompanyProfileSchema>;

export const HIRING_BUDGET_MIN_RUPEES = 100;

/** Hiring preferences: categories, a typical budget range (rupees in, paise out) and the experience wanted. */
export const hiringPreferencesSchema = z
  .object({
    categoryIds: idListSchema({ max: CP.preferredCategoriesMax, maxMessage: `Choose at most ${CP.preferredCategoriesMax} categories.` }),
    budgetMin: optionalRupees({ min: HIRING_BUDGET_MIN_RUPEES }),
    budgetMax: optionalRupees({ min: HIRING_BUDGET_MIN_RUPEES }),
    preferredExperience: z
      .enum(EXPERIENCE_PREFERENCE_OPTIONS, { error: "Choose an experience level." })
      .transform((value) => (value === ANY_OPTION ? null : value)),
  })
  .superRefine((value, ctx) => {
    if ((value.budgetMin === null) !== (value.budgetMax === null)) {
      const path = value.budgetMin === null ? "budgetMin" : "budgetMax";
      ctx.addIssue({ code: "custom", path: [path], message: "Enter both amounts, or leave both empty." });
    }
    if (value.budgetMin !== null && value.budgetMax !== null && value.budgetMin > value.budgetMax) {
      ctx.addIssue({ code: "custom", path: ["budgetMax"], message: "The maximum must be at least the minimum." });
    }
  })
  .transform((value) => ({
    categoryIds: value.categoryIds,
    typicalBudget: value.budgetMin !== null && value.budgetMax !== null ? { minMinor: value.budgetMin, maxMinor: value.budgetMax } : null,
    preferredExperience: value.preferredExperience,
  }));
export type HiringPreferencesInput = z.input<typeof hiringPreferencesSchema>;
export type HiringPreferences = z.output<typeof hiringPreferencesSchema>;

/** Avatar or logo: an uploaded file id, or null to remove the picture. */
export const pictureFileSchema = z.object({ fileId: objectIdSchema.nullable() });
export type PictureFileInput = z.input<typeof pictureFileSchema>;
