import { slugify, uniqueSlug } from "@/lib/slug";
import { CategoryModel, type CategoryAttrs, type CategoryDocument } from "@/server/models/category";
import {
  ClientProfileModel,
  type ClientProfileAttrs,
  type ClientProfileDocument,
} from "@/server/models/client-profile";
import {
  FreelancerProfileModel,
  type FreelancerProfileAttrs,
  type FreelancerProfileDocument,
} from "@/server/models/freelancer-profile";
import { JobModel, type JobAttrs, type JobDocument } from "@/server/models/job";
import { JobInvitationModel, type JobInvitationAttrs, type JobInvitationDocument } from "@/server/models/job-invitation";
import {
  PortfolioProjectModel,
  type PortfolioProjectAttrs,
  type PortfolioProjectDocument,
} from "@/server/models/portfolio-project";
import { ProposalModel, type ProposalAttrs, type ProposalDocument } from "@/server/models/proposal";
import { SavedJobModel, type SavedJobAttrs, type SavedJobDocument } from "@/server/models/saved-job";
import { SkillModel, type SkillAttrs, type SkillDocument } from "@/server/models/skill";
import { daysFromNow, nextFactoryId, pick, slugSuffix } from "./sequence";
import { createClientUser, createFreelancerUser } from "./users";

/**
 * Factories for taxonomy, profiles and the hiring funnel. Each creates the
 * documents it depends on unless you pass their ids, and accepts overrides
 * for any field. Amounts are paise.
 */

const CATEGORY_NAMES = ["Web development", "Design and creative", "Data science and analytics", "Writing and content"];
const SKILL_NAMES = ["React", "Figma", "SQL", "Copywriting", "Node.js", "Power BI", "UX research", "Technical writing"];

export async function createCategory(overrides: Partial<CategoryAttrs> = {}): Promise<CategoryDocument> {
  const n = nextFactoryId();
  const name = pick(CATEGORY_NAMES, n);
  return CategoryModel.create({
    name,
    slug: `${slugify(name)}-${n}`,
    description: `Work in ${name.toLowerCase()}, from quick fixes to long projects.`,
    icon: "briefcase",
    order: n * 10,
    isActive: true,
    ...overrides,
  });
}

export async function createSkill(overrides: Partial<SkillAttrs> = {}): Promise<SkillDocument> {
  const n = nextFactoryId();
  const name = pick(SKILL_NAMES, n);
  const category = overrides.category ?? (await createCategory())._id;
  return SkillModel.create({ name, slug: `${slugify(name)}-${n}`, category, isActive: true, ...overrides });
}

export async function createFreelancerProfile(
  overrides: Partial<FreelancerProfileAttrs> = {},
): Promise<FreelancerProfileDocument> {
  const user = overrides.user ?? (await createFreelancerUser({ isDemo: overrides.isDemo ?? false }))._id;
  return FreelancerProfileModel.create({
    user,
    headline: "Full-stack developer building fast, accessible web apps",
    bio: "I help small teams ship web products: React and Next.js on the front end, Node.js and MongoDB behind it. I write tests, document what I build and keep clients updated every week.",
    hourlyRate: 150_000,
    skills: [],
    experienceLevel: "INTERMEDIATE",
    yearsExperience: 5,
    location: { city: "Pune", country: "India" },
    languages: [
      { name: "English", proficiency: "FLUENT" },
      { name: "Hindi", proficiency: "NATIVE" },
    ],
    availability: "AVAILABLE",
    visibility: "PUBLIC",
    ...overrides,
  });
}

export async function createClientProfile(overrides: Partial<ClientProfileAttrs> = {}): Promise<ClientProfileDocument> {
  const n = nextFactoryId();
  const user = overrides.user ?? (await createClientUser({ isDemo: overrides.isDemo ?? false }))._id;
  return ClientProfileModel.create({
    user,
    companyName: `${pick(["Saffron Labs", "Monsoon Analytics", "Bluepeak Retail", "Kite Logistics"], n)} ${n}`,
    companySize: "2_10",
    industry: "Software",
    description: "A small product team that hires specialists for focused projects.",
    location: { city: "Bengaluru", country: "India" },
    ...overrides,
  });
}

export async function createPortfolioProject(
  overrides: Partial<PortfolioProjectAttrs> = {},
): Promise<PortfolioProjectDocument> {
  const freelancer = overrides.freelancer ?? (await createFreelancerUser({ isDemo: overrides.isDemo ?? false }))._id;
  return PortfolioProjectModel.create({
    freelancer,
    title: "Inventory dashboard for a spice exporter",
    description: "Replaced a shared spreadsheet with a dashboard that tracks stock, orders and shipments per warehouse.",
    skills: [],
    images: [],
    link: null,
    ...overrides,
  });
}

const JOB_TITLES = [
  "Build a booking dashboard for a yoga studio",
  "Redesign the onboarding flow of a personal finance app",
  "Set up analytics dashboards for an online store",
  "Write product descriptions for a handloom catalogue",
];

const JOB_DESCRIPTION =
  "We need an experienced freelancer to plan, build and hand over this project. You will work with our product lead, share progress twice a week and document what you deliver so our team can maintain it.";

/** An OPEN, published, PUBLIC fixed-price job with one skill (creates its client, category and skill). */
export async function createJob(overrides: Partial<JobAttrs> = {}): Promise<JobDocument> {
  const n = nextFactoryId();
  const isDemo = overrides.isDemo ?? false;
  const title = overrides.title ?? pick(JOB_TITLES, n);
  const category = overrides.category ?? (await createCategory())._id;
  const skills = overrides.skills ?? [(await createSkill({ category }))._id];
  const client = overrides.client ?? (await createClientUser({ isDemo }))._id;
  return JobModel.create({
    title,
    slug: uniqueSlug(title, slugSuffix(n)),
    description: JOB_DESCRIPTION,
    category,
    skills,
    budgetType: "FIXED",
    budgetMin: 2_000_000,
    budgetMax: 5_000_000,
    experienceLevel: "INTERMEDIATE",
    duration: "ONE_TO_THREE_MONTHS",
    engagement: "SHORT_TERM",
    client,
    status: "OPEN",
    visibility: "PUBLIC",
    publishedAt: new Date(),
    isDemo,
    ...overrides,
  });
}

const COVER_LETTER =
  "I have built similar products for two clients this year and can start next week. I would begin with a short call to confirm the scope, share a plan with milestones, and send a working preview at the end of the first week.";

/** A SUBMITTED proposal (creates the job and freelancer unless given). */
export async function createProposal(overrides: Partial<ProposalAttrs> = {}): Promise<ProposalDocument> {
  const isDemo = overrides.isDemo ?? false;
  const job = overrides.job ? await JobModel.findById(overrides.job).orFail() : await createJob({ isDemo });
  const freelancer = overrides.freelancer ?? (await createFreelancerUser({ isDemo }))._id;
  const status = overrides.status ?? "SUBMITTED";
  return ProposalModel.create({
    job: job._id,
    freelancer,
    client: job.client,
    coverLetter: COVER_LETTER,
    bidAmount: 3_500_000,
    bidType: job.budgetType,
    deliveryDays: 21,
    status,
    statusHistory: [{ status, at: new Date(), by: freelancer }],
    isDemo,
    ...overrides,
  });
}

/** A PENDING invitation that expires in 14 days. */
export async function createJobInvitation(
  overrides: Partial<JobInvitationAttrs> = {},
): Promise<JobInvitationDocument> {
  const isDemo = overrides.isDemo ?? false;
  const job = overrides.job ? await JobModel.findById(overrides.job).orFail() : await createJob({ isDemo });
  const freelancer = overrides.freelancer ?? (await createFreelancerUser({ isDemo }))._id;
  return JobInvitationModel.create({
    job: job._id,
    client: job.client,
    freelancer,
    message: "Your portfolio matches what we need. Would you like to send a proposal?",
    status: "PENDING",
    expiresAt: daysFromNow(14),
    isDemo,
    ...overrides,
  });
}

export async function createSavedJob(overrides: Partial<SavedJobAttrs> = {}): Promise<SavedJobDocument> {
  const isDemo = overrides.isDemo ?? false;
  const user = overrides.user ?? (await createFreelancerUser({ isDemo }))._id;
  const job = overrides.job ?? (await createJob({ isDemo }))._id;
  return SavedJobModel.create({ user, job, isDemo, ...overrides });
}
