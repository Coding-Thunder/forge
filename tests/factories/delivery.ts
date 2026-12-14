import type { Types } from "mongoose";
import { ContractModel, type ContractAttrs, type ContractDocument } from "@/server/models/contract";
import { ConversationModel, type ConversationAttrs, type ConversationDocument } from "@/server/models/conversation";
import { DisputeModel, type DisputeAttrs, type DisputeDocument } from "@/server/models/dispute";
import { JobModel } from "@/server/models/job";
import { MessageModel, type MessageAttrs, type MessageDocument } from "@/server/models/message";
import { MilestoneModel, type MilestoneAttrs, type MilestoneDocument } from "@/server/models/milestone";
import { ProposalModel } from "@/server/models/proposal";
import { ReportModel, type ReportAttrs, type ReportDocument } from "@/server/models/report";
import { ReviewModel, type ReviewAttrs, type ReviewDocument } from "@/server/models/review";
import { daysFromNow, nextFactoryId, pick } from "./sequence";
import { createJob, createProposal } from "./marketplace";
import { createClientUser, createFreelancerUser, createUser } from "./users";

/**
 * Factories for contracts, milestones, reviews, disputes, reports and
 * messaging. Each creates what it depends on unless you pass the ids.
 */

/** An ACTIVE off-platform contract from an ACCEPTED proposal (creates the proposal, job and both users). */
export async function createContract(overrides: Partial<ContractAttrs> = {}): Promise<ContractDocument> {
  const isDemo = overrides.isDemo ?? false;
  const proposal = overrides.proposal
    ? await ProposalModel.findById(overrides.proposal).orFail()
    : await createProposal({ status: "ACCEPTED", isDemo });
  const job = await JobModel.findById(proposal.job).orFail();
  const status = overrides.status ?? "ACTIVE";
  return ContractModel.create({
    job: job._id,
    proposal: proposal._id,
    client: proposal.client,
    freelancer: proposal.freelancer,
    title: job.title,
    terms: "Deliver the agreed scope in two milestones. Each milestone is reviewed within three working days.",
    type: job.budgetType,
    amount: proposal.bidAmount,
    paymentMode: "OFF_PLATFORM",
    startDate: new Date(),
    deadline: daysFromNow(30),
    status,
    statusHistory: [{ status, at: new Date(), by: proposal.client }],
    acceptedAt: status === "PENDING_ACCEPTANCE" ? null : new Date(),
    isDemo,
    ...overrides,
  });
}

/** A PENDING, UNPAID milestone (creates the contract unless given). */
export async function createMilestone(overrides: Partial<MilestoneAttrs> = {}): Promise<MilestoneDocument> {
  const n = nextFactoryId();
  const isDemo = overrides.isDemo ?? false;
  const contract = overrides.contract ?? (await createContract({ isDemo }))._id;
  return MilestoneModel.create({
    contract,
    order: n,
    title: pick(["Wireframes and sign-off", "First working version", "Final delivery and handover"], n),
    description: "Scope as agreed in the contract terms.",
    amount: 1_500_000,
    dueDate: daysFromNow(14),
    status: "PENDING",
    payment: { status: "UNPAID" },
    isDemo,
    ...overrides,
  });
}

/**
 * A 5-star review on a COMPLETED contract. The reviewer defaults to the
 * client; direction and reviewee follow from the reviewer.
 */
export async function createReview(overrides: Partial<ReviewAttrs> = {}): Promise<ReviewDocument> {
  const isDemo = overrides.isDemo ?? false;
  const contract = overrides.contract
    ? await ContractModel.findById(overrides.contract).orFail()
    : await createContract({ status: "COMPLETED", completedAt: new Date(), isDemo });
  const reviewer = overrides.reviewer ?? contract.client;
  const fromClient = reviewer.equals(contract.client);
  return ReviewModel.create({
    contract: contract._id,
    reviewer,
    reviewee: fromClient ? contract.freelancer : contract.client,
    direction: fromClient ? "CLIENT_TO_FREELANCER" : "FREELANCER_TO_CLIENT",
    rating: 5,
    comment: fromClient
      ? "Clear communication, delivered on time and documented everything."
      : "Well-prepared brief and quick feedback on every milestone.",
    isDemo,
    ...overrides,
  });
}

/** An OPEN dispute raised by the client against the freelancer of a DISPUTED contract. */
export async function createDispute(overrides: Partial<DisputeAttrs> = {}): Promise<DisputeDocument> {
  const isDemo = overrides.isDemo ?? false;
  const contract = overrides.contract
    ? await ContractModel.findById(overrides.contract).orFail()
    : await createContract({ status: "DISPUTED", isDemo });
  return DisputeModel.create({
    contract: contract._id,
    raisedBy: contract.client,
    against: contract.freelancer,
    reason: "MISSED_DEADLINE",
    description: "The second milestone is two weeks late and the freelancer has not replied to messages since.",
    status: "OPEN",
    isDemo,
    ...overrides,
  });
}

/** An OPEN report about a job (creates the reporter and the job unless given). */
export async function createReport(overrides: Partial<ReportAttrs> = {}): Promise<ReportDocument> {
  const isDemo = overrides.isDemo ?? false;
  const reporter = overrides.reporter ?? (await createUser({ isDemo }))._id;
  const targetId = overrides.targetId ?? (await createJob({ isDemo }))._id.toHexString();
  return ReportModel.create({
    reporter,
    targetType: "JOB",
    targetId,
    reason: "SPAM",
    details: "The listing asks applicants to pay a registration fee before starting.",
    status: "OPEN",
    isDemo,
    ...overrides,
  });
}

/** The unique key of a conversation: sorted participant ids joined by ":", then the context. */
export function conversationKey(
  participants: readonly Types.ObjectId[],
  context: ConversationAttrs["context"] = { type: "DIRECT" },
): string {
  const ids = participants.map((id) => id.toHexString()).sort();
  const ref = context.contract ?? context.proposal ?? context.job ?? null;
  return `${ids.join(":")}:${context.type}${ref ? `:${ref.toHexString()}` : ""}`;
}

/** A DIRECT conversation between a new client and a new freelancer (or the given participants). */
export async function createConversation(overrides: Partial<ConversationAttrs> = {}): Promise<ConversationDocument> {
  const isDemo = overrides.isDemo ?? false;
  const participants = overrides.participants ?? [
    (await createClientUser({ isDemo }))._id,
    (await createFreelancerUser({ isDemo }))._id,
  ];
  const context = overrides.context ?? { type: "DIRECT" as const };
  return ConversationModel.create({
    participants,
    participantKey: conversationKey(participants, context),
    context,
    lastMessageAt: new Date(),
    reads: [],
    unread: [],
    isDemo,
    ...overrides,
  });
}

/** A USER message from the first participant (creates the conversation unless given). */
export async function createMessage(overrides: Partial<MessageAttrs> = {}): Promise<MessageDocument> {
  const isDemo = overrides.isDemo ?? false;
  const conversation = overrides.conversation
    ? await ConversationModel.findById(overrides.conversation).orFail()
    : await createConversation({ isDemo });
  const sender = overrides.sender ?? conversation.participants[0] ?? null;
  return MessageModel.create({
    conversation: conversation._id,
    kind: "USER",
    sender,
    body: "Thanks for the update. The preview looks good; I left two comments on the checkout page.",
    attachments: [],
    isDemo,
    ...overrides,
  });
}
