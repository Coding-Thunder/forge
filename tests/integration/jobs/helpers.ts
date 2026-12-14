import type { Types } from "mongoose";
import type { z } from "zod";
import type { NotificationType, UploadPurpose } from "@/lib/domain/enums";
import { jobFormSchema, updateJobSchema, type JobFormInput, type JobFormValues, type UpdateJobValues } from "@/lib/validation/jobs";
import { submitProposalSchema, type SubmitProposalInput } from "@/lib/validation/proposals";
import type { Actor, Viewer } from "@/server/auth/viewer";
import { FileModel, type FileDocument } from "@/server/models/file";
import type { FreelancerProfileAttrs } from "@/server/models/freelancer-profile";
import { NotificationModel } from "@/server/models/notification";
import type { UserDocument } from "@/server/models/user";
import {
  actorFromUser,
  createCategory,
  createClientProfile,
  createFreelancerProfile,
  createSkill,
  createUser,
  nextFactoryId,
  type UserOverrides,
} from "../../factories";

/**
 * Shared fixtures for the F4 tests (jobs, proposals and invitations): a small
 * taxonomy, members with profiles, and form values parsed through the same
 * schemas the actions use (rupees in, paise out).
 */

export interface JobTaxonomy {
  categoryId: string;
  skillId: string;
  otherSkillId: string;
}

export async function createJobTaxonomy(): Promise<JobTaxonomy> {
  const category = await createCategory({ name: "Web development" });
  const react = await createSkill({ name: "React", category: category._id });
  const node = await createSkill({ name: "Node.js", category: category._id });
  return {
    categoryId: category._id.toHexString(),
    skillId: react._id.toHexString(),
    otherSkillId: node._id.toHexString(),
  };
}

export const JOB_DESCRIPTION =
  "We run three yoga studios in Pune and need a booking dashboard for classes, instructors and memberships, handed over with documentation.";

/** What the job form sends (budgets in rupees). */
export function jobForm(taxonomy: JobTaxonomy, overrides: Partial<JobFormInput> = {}): JobFormInput {
  return {
    title: "Build a booking dashboard for a yoga studio",
    description: JOB_DESCRIPTION,
    categoryId: taxonomy.categoryId,
    skillIds: [taxonomy.skillId],
    budgetType: "FIXED",
    budgetMin: "20000",
    budgetMax: "50000",
    experienceLevel: "INTERMEDIATE",
    duration: "ONE_TO_THREE_MONTHS",
    engagement: "SHORT_TERM",
    freelancersNeeded: "1",
    visibility: "PUBLIC",
    attachmentIds: [],
    ...overrides,
  };
}

/** The parsed job form, as the services receive it (budgets in paise). */
export function jobValues(taxonomy: JobTaxonomy, overrides: Partial<JobFormInput> = {}): JobFormValues {
  return jobFormSchema.parse(jobForm(taxonomy, overrides));
}

export function updateValues(
  jobId: Types.ObjectId | string,
  taxonomy: JobTaxonomy,
  overrides: Partial<JobFormInput> = {},
  publish = false,
): UpdateJobValues {
  return updateJobSchema.parse({ jobId: String(jobId), ...jobForm(taxonomy, overrides), publish });
}

export const COVER_LETTER =
  "I have built two booking systems for fitness studios this year. I would start with a short call to confirm the scope, then share a plan with milestones and a working preview at the end of the first week.";

type ProposalFormOverrides = Partial<Pick<z.input<typeof submitProposalSchema>, "invitationId" | "coverLetter">> & {
  bidAmount?: string;
  deliveryDays?: string;
  portfolioRefs?: string[];
  attachmentIds?: string[];
};

/** What the proposal form sends for `jobId` (bid ₹35,000, 21 days). */
export function proposalForm(jobId: Types.ObjectId | string, overrides: ProposalFormOverrides = {}): z.input<typeof submitProposalSchema> {
  return {
    jobId: String(jobId),
    invitationId: null,
    coverLetter: COVER_LETTER,
    bidAmount: "35000",
    deliveryDays: "21",
    portfolioRefs: [],
    attachmentIds: [],
    ...overrides,
  };
}

/** The parsed proposal form, as the services receive it (bid in paise). */
export function proposalValues(jobId: Types.ObjectId | string, overrides: ProposalFormOverrides = {}): SubmitProposalInput {
  return submitProposalSchema.parse(proposalForm(jobId, overrides));
}

export interface Member {
  user: UserDocument;
  actor: Actor;
  id: string;
}

/** A CLIENT (a paying member unless `membership` says otherwise) with a company profile. */
export async function clientMember(overrides: UserOverrides = {}): Promise<Member> {
  const user = await createUser({ role: "CLIENT", ...overrides });
  await createClientProfile({ user: user._id, isDemo: Boolean(user.isDemo) });
  return { user, actor: actorFromUser(user), id: user._id.toHexString() };
}

/** A FREELANCER (a paying member unless `membership` says otherwise) with a public profile. */
export async function freelancerMember(
  overrides: UserOverrides = {},
  profile: Pick<Partial<FreelancerProfileAttrs>, "visibility" | "headline" | "skills" | "ratingAvg"> = {},
): Promise<Member> {
  const user = await createUser({ role: "FREELANCER", ...overrides });
  await createFreelancerProfile({ ...profile, user: user._id, isDemo: Boolean(user.isDemo) });
  return { user, actor: actorFromUser(user), id: user._id.toHexString() };
}

/** A file record as an upload leaves it (the bytes are not needed by these services). */
export async function uploadedFile(owner: Types.ObjectId, purpose: UploadPurpose, originalName = "brief.pdf"): Promise<FileDocument> {
  const n = nextFactoryId();
  return FileModel.create({
    key: `private/tests/${n}-${originalName}`,
    owner,
    purpose,
    visibility: "PRIVATE",
    mimeType: "application/pdf",
    size: 2048,
    originalName,
    contexts: [],
    isDemo: false,
  });
}

/** What an admin sees while viewing `member`'s account in a support view (reads only). */
export function supportViewOf(member: Member): Viewer {
  return {
    ...member.actor,
    supportView: {
      sessionId: "64b7f0c2a1b2c3d4e5f60700",
      adminId: "64b7f0c2a1b2c3d4e5f60701",
      adminName: "Support admin",
      adminRole: "ADMIN",
      startedAt: new Date().toISOString(),
      expiresAt: new Date(Date.now() + 30 * 60 * 1000).toISOString(),
      reason: "Checking a reported problem with invitations",
      canViewMessages: false,
    },
  };
}

export async function notificationsOf(user: Types.ObjectId | string, type?: NotificationType) {
  return NotificationModel.find({ user, ...(type ? { type } : {}) })
    .sort({ createdAt: 1, _id: 1 })
    .lean();
}
