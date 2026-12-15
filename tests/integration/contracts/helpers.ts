import type { Types } from "mongoose";
import type { NotificationType, UploadPurpose } from "@/lib/domain/enums";
import { contractTitleFromJob, createContractSchema, type CreateContractFormValues, type CreateContractInput } from "@/lib/validation/contracts";
import type { Actor, Viewer } from "@/server/auth/viewer";
import { AuditLogModel } from "@/server/models/audit-log";
import { FileModel, type FileDocument } from "@/server/models/file";
import type { FreelancerProfileAttrs } from "@/server/models/freelancer-profile";
import { MilestoneModel } from "@/server/models/milestone";
import { NotificationModel } from "@/server/models/notification";
import type { UserDocument } from "@/server/models/user";
import type { JobDocument } from "@/server/models/job";
import type { ProposalDocument } from "@/server/models/proposal";
import { acceptOffer, createContractFromProposal } from "@/server/services/contracts/service";
import {
  actorFromUser,
  createClientProfile,
  createFreelancerProfile,
  createJob,
  createProposal,
  createUser,
  nextFactoryId,
  type UserOverrides,
} from "../../factories";

/**
 * Fixtures for the F5 tests (contracts, milestones, disputes, reviews and
 * reports): members with profiles, hire form input parsed through the same
 * schema the action uses (rupees in, paise out), and offers or active
 * contracts created through the services.
 */

export interface Member {
  user: UserDocument;
  actor: Actor;
  id: string;
}

export const TERMS =
  "Deliver the agreed scope in two milestones. Each milestone is reviewed within three working days of submission.";

/** A CLIENT (a paying member unless `membership` says otherwise) with a company profile. */
export async function clientMember(overrides: UserOverrides = {}): Promise<Member> {
  const user = await createUser({ role: "CLIENT", ...overrides });
  await createClientProfile({ user: user._id, isDemo: Boolean(user.isDemo) });
  return { user, actor: actorFromUser(user), id: user._id.toHexString() };
}

/** A FREELANCER (a paying member unless `membership` says otherwise) with a public profile. */
export async function freelancerMember(
  overrides: UserOverrides = {},
  profile: Pick<Partial<FreelancerProfileAttrs>, "ratingAvg" | "ratingCount" | "jobsCompleted"> = {},
): Promise<Member> {
  const user = await createUser({ role: "FREELANCER", ...overrides });
  await createFreelancerProfile({ ...profile, user: user._id, isDemo: Boolean(user.isDemo) });
  return { user, actor: actorFromUser(user), id: user._id.toHexString() };
}

/** A file record as an upload leaves it (the services never read the bytes). */
export async function uploadedFile(owner: Types.ObjectId, purpose: UploadPurpose, originalName = "delivery.pdf"): Promise<FileDocument> {
  const n = nextFactoryId();
  return FileModel.create({
    key: `private/tests/${n}-${originalName}`,
    owner,
    purpose,
    visibility: "PRIVATE",
    mimeType: "application/pdf",
    size: 4096,
    originalName,
    contexts: [],
    isDemo: false,
  });
}

export async function notificationsOf(user: Types.ObjectId | string, type?: NotificationType) {
  return NotificationModel.find({ user, ...(type ? { type } : {}) }).sort({ createdAt: 1, _id: 1 }).lean();
}

export async function auditEntries(action: string) {
  return AuditLogModel.find({ action }).sort({ createdAt: 1, _id: 1 }).lean();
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
      expiresAt: new Date(Date.now() + 30 * 60_000).toISOString(),
      reason: "Checking a contract question",
      canViewMessages: false,
    },
  };
}

export interface HireSetup {
  client: Member;
  freelancer: Member;
  job: JobDocument;
  proposal: ProposalDocument;
}

/** A client's open job with one SUBMITTED proposal from a freelancer. */
export async function hireSetup(options: { type?: "FIXED" | "HOURLY"; isDemo?: boolean } = {}): Promise<HireSetup> {
  const isDemo = options.isDemo ?? false;
  const client = await clientMember({ isDemo });
  const freelancer = await freelancerMember({ isDemo });
  const job = await createJob({
    client: client.user._id,
    budgetType: options.type ?? "FIXED",
    ...(options.type === "HOURLY" ? { budgetMin: 50_000, budgetMax: 200_000 } : {}),
    isDemo,
  });
  const proposal = await createProposal({
    job: job._id,
    freelancer: freelancer.user._id,
    bidAmount: options.type === "HOURLY" ? 120_000 : 3_000_000,
    isDemo,
  });
  return { client, freelancer, job, proposal };
}

/** Hire form values (rupees as typed) for a fixed-price ₹30,000 contract in two milestones. */
export function contractForm(proposalId: string, overrides: Partial<CreateContractFormValues> = {}): CreateContractFormValues {
  return {
    proposalId,
    title: "Marketing site rebuild",
    terms: TERMS,
    type: "FIXED",
    amount: "30000",
    startDate: "2026-12-15",
    deadline: "2027-01-31",
    milestones: [
      { title: "Design and content plan", description: "Wireframes for every page.", amount: "12000", dueDate: "2026-12-31" },
      { title: "Build and launch", description: null, amount: "18000", dueDate: "2027-01-31" },
    ],
    ...overrides,
  };
}

/** Parses hire form values with the action's schema (what the action hands the service). */
export function contractInput(proposalId: string, overrides: Partial<CreateContractFormValues> = {}): CreateContractInput {
  return createContractSchema.parse(contractForm(proposalId, overrides));
}

export interface OfferSetup extends HireSetup {
  contractId: string;
  milestoneIds: string[];
}

/** A contract offer (PENDING_ACCEPTANCE) sent through the service. */
export async function offerSetup(
  options: { type?: "FIXED" | "HOURLY"; isDemo?: boolean; form?: Partial<CreateContractFormValues> } = {},
): Promise<OfferSetup> {
  const setup = await hireSetup(options);
  const form =
    options.type === "HOURLY"
      ? {
          type: "HOURLY" as const,
          amount: "1200",
          milestones: [
            { title: "Week 1", amount: "48000", dueDate: "2026-12-22" },
            { title: "Week 2", amount: "48000", dueDate: "2026-12-29" },
          ],
          ...options.form,
        }
      : (options.form ?? {});
  // A sample account's offer keeps the job's title (§17).
  const title = setup.job.isDemo ? { title: contractTitleFromJob(setup.job.title) } : {};
  const { contractId } = await createContractFromProposal(
    setup.client.actor,
    contractInput(setup.proposal._id.toHexString(), { ...title, ...form }),
  );
  const milestones = await MilestoneModel.find({ contract: contractId }).sort({ order: 1 }).lean();
  return { ...setup, contractId, milestoneIds: milestones.map((milestone) => milestone._id.toHexString()) };
}

/** An ACTIVE contract (offer sent and accepted through the services). */
export async function activeSetup(
  options: { type?: "FIXED" | "HOURLY"; isDemo?: boolean; form?: Partial<CreateContractFormValues> } = {},
): Promise<OfferSetup> {
  const setup = await offerSetup(options);
  await acceptOffer(setup.freelancer.actor, setup.contractId);
  return setup;
}
