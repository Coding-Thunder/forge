import "server-only";
import type { QueryFilter, Types } from "mongoose";
import { pageSkip, paginated, type PageParams } from "@/lib/pagination";
import { CONVERSATION_SEARCH_MAX, MESSAGE_PAGE_SIZE, MESSAGE_PAGE_SIZE_MAX } from "@/lib/validation/messages";
import type { Viewer } from "@/server/auth/viewer";
import { connectDB } from "@/server/db/connect";
import { toObjectId } from "@/server/db/dto";
import { ForbiddenError, ValidationError } from "@/server/errors";
import { ClientProfileModel } from "@/server/models/client-profile";
import { ContractModel } from "@/server/models/contract";
import { ConversationModel, type ConversationAttrs } from "@/server/models/conversation";
import { JobModel } from "@/server/models/job";
import { MessageModel, type MessageAttrs } from "@/server/models/message";
import { UserModel } from "@/server/models/user";
import {
  canSeeMessageContent,
  isMessagingRole,
  loadParticipantConversation,
  recordSupportConversationView,
  SUPPORT_CONTENT_NOTICE,
  type LeanConversation,
} from "./access";
import { decodeMessageCursor, encodeMessageCursor } from "./keys";
import { otherLastReadAtOf, presentConversationDetail, presentConversations, toMessageDTO, type LeanMessage } from "./present";
import type { ConversationDetailDTO, ConversationListDTO, MessagePageDTO } from "./types";

/**
 * Messaging reads (docs/ARCHITECTURE.md §8, §13). Every read is limited to
 * conversations the viewer takes part in. During a support view the viewer is
 * the viewed member: list metadata is always shown; message content only
 * when the admin is a Super Admin (`supportView.canViewMessages`), and each
 * conversation opened is audited. Reads never mark anything read.
 */

export interface ListConversationsParams extends PageParams {
  /** Matches the other person's name or company, or the job or contract title. */
  q?: string;
}

export interface ListMessagesParams {
  /** Opaque cursor from `nextCursor`: messages older than it. */
  before?: string;
  /** ISO time: messages created after it (polling), oldest first. */
  after?: string;
  limit?: number;
}

function assertMessagingViewer(viewer: Viewer): void {
  if (!isMessagingRole(viewer.role)) throw new ForbiddenError("Messages are available to client and freelancer accounts.");
}

function isObjectId(value: Types.ObjectId | null | undefined): value is Types.ObjectId {
  return value !== null && value !== undefined;
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Conversations of the viewer matching `q` by the other person's name or
 * company, or by the job or contract title. Message text is not searched.
 */
async function searchFilter(me: Types.ObjectId, q: string): Promise<QueryFilter<ConversationAttrs>> {
  const pattern = new RegExp(escapeRegex(q.slice(0, CONVERSATION_SEARCH_MAX)), "i");
  const mine = { participants: me };
  const [participantIds, jobRefs, contractRefs] = await Promise.all([
    ConversationModel.distinct("participants", mine),
    ConversationModel.distinct("context.job", mine),
    ConversationModel.distinct("context.contract", mine),
  ]);
  const others = participantIds.filter((id) => !id.equals(me));
  const jobIds = jobRefs.filter(isObjectId);
  const contractIds = contractRefs.filter(isObjectId);
  const [users, companies, jobs, contracts] = await Promise.all([
    others.length > 0 ? UserModel.find({ _id: { $in: others }, fullName: pattern }).select({ _id: 1 }).lean() : Promise.resolve([]),
    others.length > 0
      ? ClientProfileModel.find({ user: { $in: others }, companyName: pattern }).select({ user: 1 }).lean()
      : Promise.resolve([]),
    jobIds.length > 0 ? JobModel.find({ _id: { $in: jobIds }, title: pattern }).select({ _id: 1 }).lean() : Promise.resolve([]),
    contractIds.length > 0
      ? ContractModel.find({ _id: { $in: contractIds }, title: pattern }).select({ _id: 1 }).lean()
      : Promise.resolve([]),
  ]);
  const people = [...users.map((user) => user._id), ...companies.map((profile) => profile.user)];
  const or: QueryFilter<ConversationAttrs>[] = [];
  if (people.length > 0) or.push({ participants: { $in: people } });
  if (jobs.length > 0) or.push({ "context.job": { $in: jobs.map((job) => job._id) } });
  if (contracts.length > 0) or.push({ "context.contract": { $in: contracts.map((contract) => contract._id) } });
  // No match: an impossible filter keeps the count and the page consistent.
  if (or.length === 0) return { ...mine, _id: { $in: [] } };
  return { ...mine, $or: or };
}

/** Unread messages across all of the viewer's conversations. */
export async function getUnreadTotal(viewer: Viewer): Promise<number> {
  if (!isMessagingRole(viewer.role)) return 0;
  await connectDB();
  const me = toObjectId(viewer.id);
  const [result] = await ConversationModel.aggregate<{ total: number }>([
    { $match: { participants: me, unread: { $elemMatch: { user: me, count: { $gt: 0 } } } } },
    { $unwind: "$unread" },
    { $match: { "unread.user": me } },
    { $group: { _id: null, total: { $sum: "$unread.count" } } },
  ]);
  return result?.total ?? 0;
}

/** A page of the viewer's conversations, most recent activity first. */
export async function listConversations(viewer: Viewer, params: ListConversationsParams): Promise<ConversationListDTO> {
  assertMessagingViewer(viewer);
  await connectDB();
  const me = toObjectId(viewer.id);
  const q = params.q?.trim() ?? "";
  const filter: QueryFilter<ConversationAttrs> = q ? await searchFilter(me, q) : { participants: me };
  const [conversations, total, unreadTotal] = await Promise.all([
    ConversationModel.find(filter)
      .sort({ lastMessageAt: -1, _id: -1 })
      .skip(pageSkip(params))
      .limit(params.pageSize)
      .lean<LeanConversation[]>(),
    ConversationModel.countDocuments(filter),
    getUnreadTotal(viewer),
  ]);
  const items = await presentConversations(viewer, conversations);
  return { ...paginated(items, total, params), unreadTotal, contentVisible: canSeeMessageContent(viewer) };
}

/**
 * One conversation for its header and composer (opening it). In a support
 * view every opening is audited first.
 */
export async function getConversation(viewer: Viewer, conversationId: string): Promise<ConversationDetailDTO> {
  assertMessagingViewer(viewer);
  const conversation = await loadParticipantConversation(viewer.id, conversationId);
  await recordSupportConversationView(viewer, conversation._id.toHexString(), { opened: true });
  return presentConversationDetail(viewer, conversation);
}

function parseAfter(after: string): Date {
  const date = new Date(after);
  if (Number.isNaN(date.getTime())) throw new ValidationError(undefined, { after: ["Use an ISO date and time."] });
  return date;
}

/**
 * Messages of a conversation. Without `after`: the newest page, or the page
 * before `before`, read newest first and returned oldest first with
 * `nextCursor` for older messages (cursor = createdAt + _id, so pages never
 * overlap or skip). With `after`: messages created after that time, oldest
 * first, at most `limit`, with `hasNewer` when more exist.
 */
export async function listMessages(viewer: Viewer, conversationId: string, params: ListMessagesParams = {}): Promise<MessagePageDTO> {
  assertMessagingViewer(viewer);
  if (params.before && params.after) throw new ValidationError("Use either before or after, not both.");
  const conversation = await loadParticipantConversation(viewer.id, conversationId);
  if (!canSeeMessageContent(viewer)) throw new ForbiddenError(SUPPORT_CONTENT_NOTICE);
  await recordSupportConversationView(viewer, conversation._id.toHexString(), { opened: false });

  const limit = Math.min(Math.max(Math.trunc(params.limit ?? MESSAGE_PAGE_SIZE), 1), MESSAGE_PAGE_SIZE_MAX);
  const otherLastReadAt = otherLastReadAtOf(conversation, viewer.id);
  const inConversation: QueryFilter<MessageAttrs> = { conversation: conversation._id };

  if (params.after) {
    const after = parseAfter(params.after);
    const newer = await MessageModel.find({ ...inConversation, createdAt: { $gt: after } })
      .sort({ createdAt: 1, _id: 1 })
      .limit(limit + 1)
      .lean<LeanMessage[]>();
    return {
      items: newer.slice(0, limit).map(toMessageDTO),
      nextCursor: null,
      hasNewer: newer.length > limit,
      otherLastReadAt,
    };
  }

  let filter = inConversation;
  if (params.before) {
    const cursor = decodeMessageCursor(params.before);
    if (!cursor) throw new ValidationError(undefined, { before: ["This link to older messages is no longer valid. Reload the conversation."] });
    filter = {
      ...inConversation,
      $or: [{ createdAt: { $lt: cursor.createdAt } }, { createdAt: cursor.createdAt, _id: { $lt: cursor.id } }],
    };
  }
  const page = await MessageModel.find(filter)
    .sort({ createdAt: -1, _id: -1 })
    .limit(limit + 1)
    .lean<LeanMessage[]>();
  const items = page.slice(0, limit);
  const oldest = items.at(-1);
  return {
    items: items.reverse().map(toMessageDTO),
    nextCursor: page.length > limit && oldest ? encodeMessageCursor(oldest.createdAt, oldest._id) : null,
    hasNewer: false,
    otherLastReadAt,
  };
}
