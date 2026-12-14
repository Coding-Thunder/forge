import type {
  AccountStatus,
  AvailabilityStatus,
  CompanySize,
  ExperienceLevel,
  LanguageProficiency,
  ProfileVisibility,
  Role,
} from "@/lib/domain/enums";

/** DTOs of the profile and account screens (F3). Ids are strings, money is paise. */

export interface ProfileUserDTO {
  id: string;
  fullName: string;
  username: string | null;
  email: string;
  emailVerified: boolean;
  avatarUrl: string | null;
  role: Role | null;
  status: AccountStatus;
  isDemo: boolean;
  profileCompletion: number;
}

export interface NamedRef {
  id: string;
  name: string;
}

export interface ProfileLocationDTO {
  country: string;
  city: string | null;
}

export interface FreelancerProfileDTO {
  /** False until the account type is chosen (the fields then hold the defaults). */
  exists: boolean;
  headline: string;
  bio: string;
  /** Paise per hour (0 when not set). */
  hourlyRate: number;
  primaryCategory: NamedRef | null;
  skills: NamedRef[];
  experienceLevel: ExperienceLevel | null;
  yearsExperience: number;
  location: ProfileLocationDTO;
  languages: { name: string; proficiency: LanguageProficiency }[];
  availability: AvailabilityStatus;
  education: { school: string; degree: string | null; from: number | null; to: number | null }[];
  certifications: { name: string; issuer: string | null; year: number | null }[];
  links: { website: string | null; github: string | null; linkedin: string | null; portfolio: string | null };
  visibility: ProfileVisibility;
  ratingAvg: number;
  ratingCount: number;
  jobsCompleted: number;
}

export interface ClientProfileDTO {
  exists: boolean;
  companyName: string;
  companySize: CompanySize;
  industry: string | null;
  website: string | null;
  description: string | null;
  location: ProfileLocationDTO;
  logoUrl: string | null;
  hiringPreferences: {
    categories: NamedRef[];
    /** Paise. */
    typicalBudget: { minMinor: number; maxMinor: number } | null;
    preferredExperience: ExperienceLevel | null;
  };
  ratingAvg: number;
  ratingCount: number;
  jobsPosted: number;
  hires: number;
}

export interface NotificationPrefsDTO {
  emailMessages: boolean;
  emailProposals: boolean;
  emailContracts: boolean;
  emailMarketing: boolean;
}

export interface SelectOptionDTO {
  value: string;
  label: string;
}

export interface SkillOptionDTO {
  value: string;
  label: string;
  /** Category name (group heading in the picker). */
  group?: string;
}

/** Category and skill choices for the profile forms (active ones plus any already saved). */
export interface TaxonomyOptionsDTO {
  categories: SelectOptionDTO[];
  skills: SkillOptionDTO[];
}
