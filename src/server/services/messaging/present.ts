import "server-only";
import type { Route } from "next";
import type { Types } from "mongoose";
import { CONVERSATION_CONTEXT_TYPE_LABELS } from "@/lib/domain/enums";
import { can } from "@/server/auth/rbac";
import type { Viewer } from "@/server/auth/viewer";
import { toIso, toIsoOrNull } from "@/server/db/dto";
import { ClientProfileModel } from "@/server/models/client-profile";
import { ContractModel } from "@/server/models/contract";
import { FreelancerProfileModel } from "@/server/models/freelancer-profile";
import { JobModel } from "@/server/models/job";
import type { MessageAttrs } from "@/server/models/message";
import { ProposalModel } from "@/server/models/proposal";
import { UserModel } from "@/server/models/user";
import { canSeeMessageContent, otherParticipantOf, type LeanConversation } from "./access";
import { contextHrefFor } from "./paths";
import type {
  ConversationContextDTO,
  ConversationContextRefs,
  ConversationDetailDTO,
  ConversationListItemDTO,
  ConversationParticipantDTO,
  MessageDTO,
} from "./types";

/**
 * Builds the messaging DTOs for one viewer: the other participant (name,
 * avatar, company or headline, profile link), the context label and link,
 * previews, unread counts and read receipts. Lookups are batched per page.
 */

export type LeanMessage = MessageAttrs & { _id: Types.ObjectId };

const FORMER_MEMBER = "Former member";
const MISSING_JOB = "Job no longer available";

export function toMessageDTO(message: LeanMessage): MessageDTO {
  const removed = Boolean(message.deletedAt);
  return {
    id: message._id.toHexString(),
    conversationId: message.conversation.toHexString(),
    kind: message.kind ?? "USER",
    senderId: message.sender ? message.sender.toHexString() : null,
    body: removed ? "" : message.body,
    attachments: removed
      ? []
      : message.attachments.map((ref) => ({
          file: ref.file.toHexString(),
          url: ref.url,
          name: ref.name,
          size: ref.size,
          mimeType: ref.mimeType,
        })),
    createdAt: toIso(message.createdAt),
    removed,
  };
}

function formerMember(id: string): ConversationParticipantDTO {
  return { id, fullName: FORMER_MEMBER, subtitle: null, avatarUrl: null, role: null, profileHref: null, active: false };
}

async function loadParticipants(ids: readonly Types.ObjectId[]): Promise<Map<string, ConversationParticipantDTO>> {
  const records = new Map<string, ConversationParticipantDTO>();
  if (ids.length === 0) return records;
  const users = await UserModel.find({ _id: { $in: ids } })
    .select({ fullName: 1, avatar: 1, role: 1, username: 1, status: 1, deletedAt: 1 })
    .lean();
  const clientIds = users.filter((user) => user.role === "CLIENT").map((user) => user._id);
  const freelancerIds = users.filter((user) => user.role === "FREELANCER").map((user) => user._id);
  const [clients, freelancers] = await Promise.all([
    clientIds.length > 0
      ? ClientProfileModel.find({ user: { $in: clientIds } }).select({ user: 1, companyName: 1 }).lean()
      : Promise.resolve([]),
    freelancerIds.length > 0
      ? FreelancerProfileModel.find({ user: { $in: freelancerIds } }).select({ user: 1, headline: 1, visibility: 1 }).lean()
      : Promise.resolve([]),
  ]);
  const companies = new Map(clients.map((profile) => [profile.user.toHexString(), profile.companyName]));
  const profiles = new Map(freelancers.map((profile) => [profile.user.toHexString(), profile]));

  for (const user of users) {
    const id = user._id.toHexString();
    const active = user.status === "ACTIVE" && !user.deletedAt;
    const profile = profiles.get(id);
    const publicProfile = active && user.role === "FREELANCER" && user.username && profile?.visibility === "PUBLIC";
    const subtitle = user.role === "CLIENT" ? companies.get(id) : profile?.headline;
    records.set(id, {
      id,
      fullName: user.fullName,
      subtitle: subtitle?.trim() ? subtitle.trim() : null,
      avatarUrl: user.avatar ?? null,
      role: user.role ?? null,
      profileHref: publicProfile ? (`/freelancers/${encodeURIComponent(user.username ?? "")}` as Route) : null,
      active,
    });
  }
  return records;
}

interface ContextRecord {
  refs: ConversationContextRefs;
  title: string | null;
}

/** Ids and titles of the records the conversations are about (jobs, proposals, contracts). */
async function loadContexts(conversations: readonly LeanConversation[]): Promise<Map<string, ContextRecord>> {
  const proposalIdsWithoutJob = conversations
    .filter((conversation) => conversation.context.type === "PROPOSAL" && !conversation.context.job && conversation.context.proposal)
    .map((conversation) => conversation.context.proposal as Types.ObjectId);
  const proposals =
    proposalIdsWithoutJob.length > 0
      ? await ProposalModel.find({ _id: { $in: proposalIdsWithoutJob } }).select({ job: 1 }).lean()
      : [];
  const jobOfProposal = new Map(proposals.map((proposal) => [proposal._id.toHexString(), proposal.job]));

  const jobIdOf = (conversation: LeanConversation): Types.ObjectId | null =>
    conversation.context.job ?? (conversation.context.proposal ? (jobOfProposal.get(conversation.context.proposal.toHexString()) ?? null) : null);

  const jobIds = conversations.map(jobIdOf).filter((id): id is Types.ObjectId => id !== null);
  const contractIds = conversations
    .map((conversation) => conversation.context.contract ?? null)
    .filter((id): id is Types.ObjectId => id !== null);
  const [jobs, contracts] = await Promise.all([
    jobIds.length > 0 ? JobModel.find({ _id: { $in: jobIds } }).select({ title: 1 }).lean() : Promise.resolve([]),
    contractIds.length > 0 ? ContractModel.find({ _id: { $in: contractIds } }).select({ title: 1 }).lean() : Promise.resolve([]),
  ]);
  const jobTitles = new Map(jobs.map((job) => [job._id.toHexString(), job.title]));
  const contractTitles = new Map(contracts.map((contract) => [contract._id.toHexString(), contract.title]));

  const records = new Map<string, ContextRecord>();
  for (const conversation of conversations) {
    const { type, proposal, contract } = conversation.context;
    const jobId = jobIdOf(conversation)?.toHexString() ?? null;
    const contractId = contract?.toHexString() ?? null;
    const refs: ConversationContextRefs = { type, jobId, proposalId: proposal?.toHexString() ?? null, contractId };
    let title: string | null = null;
    if (type === "CONTRACT") {
      title = (contractId ? contractTitles.get(contractId) : undefined) ?? (jobId ? jobTitles.get(jobId) : undefined) ?? null;
    } else if (type === "PROPOSAL" || type === "INVITATION") {
      title = (jobId ? jobTitles.get(jobId) : undefined) ?? MISSING_JOB;
    }
    records.set(conversation._id.toHexString(), { refs, title });
  }
  return records;
}

function contextDTO(viewer: Viewer, record: ContextRecord): ConversationContextDTO {
  return {
    type: record.refs.type,
    label: CONVERSATION_CONTEXT_TYPE_LABELS[record.refs.type],
    title: record.title,
    href: contextHrefFor(viewer.role, record.refs),
  };
}

function entryFor<T extends { user: Types.ObjectId }>(entries: readonly T[] | undefined, userId: string): T | undefined {
  return entries?.find((entry) => entry.user.toHexString() === userId);
}

function listItem(
  viewer: Viewer,
  conversation: LeanConversation,
  participants: Map<string, ConversationParticipantDTO>,
  contexts: Map<string, ContextRecord>,
): ConversationListItemDTO {
  const id = conversation._id.toHexString();
  const otherId = otherParticipantOf(conversation, viewer.id).toHexString();
  const other = participants.get(otherId) ?? formerMember(otherId);
  const context = contexts.get(id) ?? { refs: { type: conversation.context.type }, title: null };
  const last = conversation.lastMessage ?? null;
  const contentVisible = canSeeMessageContent(viewer);
  return {
    id,
    other,
    context: contextDTO(viewer, context),
    lastMessage: last
      ? {
          preview: contentVisible ? last.body : null,
          fromViewer: last.sender ? last.sender.toHexString() === viewer.id : false,
          system: !last.sender,
          at: toIso(last.at),
        }
      : null,
    lastMessageAt: toIso(conversation.lastMessageAt),
    unreadCount: entryFor(conversation.unread, viewer.id)?.count ?? 0,
  };
}

/** List items for a page of the viewer's conversations, in the given order. */
export async function presentConversations(viewer: Viewer, conversations: readonly LeanConversation[]): Promise<ConversationListItemDTO[]> {
  if (conversations.length === 0) return [];
  const otherIds = conversations.map((conversation) => otherParticipantOf(conversation, viewer.id));
  const [participants, contexts] = await Promise.all([loadParticipants(otherIds), loadContexts(conversations)]);
  return conversations.map((conversation) => listItem(viewer, conversation, participants, contexts));
}

/** Why the viewer cannot send in this conversation, or null when they can. */
function sendBlockedReason(viewer: Viewer, conversation: LeanConversation, other: ConversationParticipantDTO): string | null {
  if (viewer.supportView) return "Support view is read-only, so messages can't be sent.";
  if (!viewer.role || !can(viewer.role, "message.use")) return "Your account can't send messages.";
  if (viewer.isDemo !== conversation.isDemo) {
    return conversation.isDemo
      ? "This is a sample conversation in FORGE's simulated marketplace, so it can't receive messages."
      : "Demo accounts can only message sample profiles in FORGE's simulated marketplace.";
  }
  if (!other.active) return `${other.fullName}'s account is not active, so they can't receive messages.`;
  if (!viewer.emailVerified) return "Verify your email address to send messages.";
  return null;
}

/** The open conversation: list fields plus read receipts, content visibility and whether the viewer can reply. */
export async function presentConversationDetail(viewer: Viewer, conversation: LeanConversation): Promise<ConversationDetailDTO> {
  const [item] = await presentConversations(viewer, [conversation]);
  if (!item) throw new Error("messaging.present: conversation could not be presented");
  const otherId = item.other.id;
  const blocked = sendBlockedReason(viewer, conversation, item.other);
  return {
    ...item,
    contentVisible: canSeeMessageContent(viewer),
    viewerLastReadAt: toIsoOrNull(entryFor(conversation.reads, viewer.id)?.lastReadAt ?? null),
    otherLastReadAt: toIsoOrNull(entryFor(conversation.reads, otherId)?.lastReadAt ?? null),
    canSend: blocked === null,
    sendBlockedReason: blocked,
  };
}

/** The other participant's last read time, for "Seen" receipts. */
export function otherLastReadAtOf(conversation: LeanConversation, viewerId: string): string | null {
  const otherId = otherParticipantOf(conversation, viewerId).toHexString();
  return toIsoOrNull(entryFor(conversation.reads, otherId)?.lastReadAt ?? null);
}
