import "server-only";
import type { ClientSession, Types } from "mongoose";
import type { ConversationContextType } from "@/lib/domain/enums";
import { MESSAGE_BODY_MAX, MESSAGE_RATE_LIMIT, type SendMessageInput, type StartConversationInput } from "@/lib/validation/messages";
import { isDuplicateKeyError } from "@/server/actions/_lib/errors";
import type { Actor } from "@/server/auth/viewer";
import { connectDB } from "@/server/db/connect";
import { isObjectIdString, toIso, toObjectId } from "@/server/db/dto";
import { withTransaction } from "@/server/db/transaction";
import { ConflictError, ForbiddenError, NotFoundError, ReadOnlyError, ValidationError } from "@/server/errors";
import { logger } from "@/server/logger";
import { ContractModel } from "@/server/models/contract";
import { ConversationModel } from "@/server/models/conversation";
import { FreelancerProfileModel } from "@/server/models/freelancer-profile";
import { JobInvitationModel } from "@/server/models/job-invitation";
import { MessageModel } from "@/server/models/message";
import { NotificationModel } from "@/server/models/notification";
import { ProposalModel } from "@/server/models/proposal";
import { UserModel } from "@/server/models/user";
import { markNotificationsRead, notify } from "@/server/notifications";
import { assertSameDataRealm } from "@/server/security/demo-guard";
import { assertRateLimit } from "@/server/security/rate-limit";
import { attachFileContext, getOwnedFileRefs } from "@/server/storage";
import { assertCanMessage, isMessagingRole, loadParticipantConversation, otherParticipantOf, type LeanConversation } from "./access";
import { clipMessageBody, messagePreview, normalizeMessageBody, participantKeyFor } from "./keys";
import { conversationHref } from "./paths";
import { toMessageDTO, type LeanMessage } from "./present";
import type { ConversationContextRefs, MessageDTO } from "./types";

/**
 * Messaging service (docs/ARCHITECTURE.md §8, §22): the only code that writes
 * conversations and messages.
 *
 * - `ensureConversation` is an idempotent upsert on `participantKey` (unique
 *   index), safe when two requests race.
 * - `postSystemMessage` adds a SYSTEM message (no sender) for events other
 *   services announce in a conversation. System messages move the
 *   conversation to the top but do not count as unread and notify nobody:
 *   the service that posts one sends its own notification.
 * - `sendMessage` checks participation, permission, verified email, the
 *   demo realm, attachment ownership and a rate limit of 30 messages a
 *   minute. One update sets the preview and bumps the recipient's unread
 *   count with `$inc`; the recipient is notified only when that count goes
 *   from 0 to 1, so a burst of messages makes one notification.
 * - `markConversationRead` records the reader's `lastReadAt` (read receipts:
 *   a message is "Seen" once the other participant's `lastReadAt` is at or
 *   after its `createdAt`) and resets their unread count. Never in a support
 *   view.
 */

export interface EnsureConversationInput {
  participantIds: [string, string];
  context: { type: ConversationContextType; jobId?: string; proposalId?: string; contractId?: string };
  isDemo: boolean;
  session?: ClientSession | null;
}

const MEMBER_NOT_FOUND = "Member not found.";
const NOT_ACTIVE = (name: string) => `${name}'s account is not active, so they can't receive messages.`;

function optionalObjectId(value: string | null | undefined, field: string): Types.ObjectId | null {
  if (value === undefined || value === null || value === "") return null;
  if (!isObjectIdString(value)) throw new ValidationError(undefined, { [field]: ["Invalid id."] });
  return toObjectId(value);
}

/** Validates the context and keeps only the references its type uses. */
function normalizeContext(context: EnsureConversationInput["context"]): {
  refs: ConversationContextRefs;
  stored: { type: ConversationContextType; job: Types.ObjectId | null; proposal: Types.ObjectId | null; contract: Types.ObjectId | null };
} {
  const job = optionalObjectId(context.jobId, "jobId");
  const proposal = optionalObjectId(context.proposalId, "proposalId");
  const contract = optionalObjectId(context.contractId, "contractId");
  if (context.type === "PROPOSAL" && !proposal) throw new ValidationError(undefined, { proposalId: ["A proposal conversation needs the proposal."] });
  if (context.type === "CONTRACT" && !contract) throw new ValidationError(undefined, { contractId: ["A contract conversation needs the contract."] });
  if (context.type === "INVITATION" && !job) throw new ValidationError(undefined, { jobId: ["An invitation conversation needs the job."] });
  const stored =
    context.type === "DIRECT"
      ? { type: context.type, job: null, proposal: null, contract: null }
      : { type: context.type, job, proposal, contract: context.type === "CONTRACT" ? contract : null };
  return {
    refs: {
      type: stored.type,
      jobId: stored.job?.toHexString() ?? null,
      proposalId: stored.proposal?.toHexString() ?? null,
      contractId: stored.contract?.toHexString() ?? null,
    },
    stored,
  };
}

/**
 * The conversation between two people about one context (§22), created on
 * first use. Safe to call repeatedly and concurrently: the unique
 * `participantKey` makes every call return the same conversation. Inside a
 * transaction pass `session`; a duplicate-key race then aborts that
 * transaction so the caller's retry finds the winner's document.
 */
export async function ensureConversation(input: EnsureConversationInput): Promise<{ conversationId: string }> {
  const [first, second] = input.participantIds;
  if (!isObjectIdString(first) || !isObjectIdString(second)) {
    throw new ValidationError("A conversation needs two valid participants.");
  }
  if (first.toLowerCase() === second.toLowerCase()) throw new ValidationError("A conversation needs two different people.");
  const { refs, stored } = normalizeContext(input.context);
  const participantKey = participantKeyFor([first, second], refs);
  const participants = [first, second].map((id) => toObjectId(id));
  const session = input.session ?? null;
  const now = new Date();

  await connectDB();
  const upsert = () =>
    ConversationModel.findOneAndUpdate(
      { participantKey },
      {
        $setOnInsert: {
          participants,
          context: stored,
          lastMessage: null,
          lastMessageAt: now,
          reads: participants.map((user) => ({ user, lastReadAt: now })),
          unread: participants.map((user) => ({ user, count: 0 })),
          isDemo: input.isDemo,
          demoBatchId: null,
        },
      },
      { upsert: true, returnDocument: "after", session, projection: { _id: 1 } },
    ).lean();

  let conversation: { _id: Types.ObjectId } | null;
  try {
    conversation = await upsert();
  } catch (error) {
    // Two first calls can race on the unique index; the loser reads the winner's document.
    if (!isDuplicateKeyError(error) || session?.inTransaction()) throw error;
    conversation = await ConversationModel.findOne({ participantKey }).select({ _id: 1 }).lean();
  }
  if (!conversation) throw new Error("messaging.ensure_conversation: the conversation was not stored");
  return { conversationId: conversation._id.toHexString() };
}

/**
 * Adds a SYSTEM message (no sender) to a conversation (§22), e.g. "Asha
 * invited you to apply to …". Long text is clipped to the message limit.
 * Without `session` the message and the conversation preview are written in
 * one transaction.
 */
export async function postSystemMessage(conversationId: string, body: string, session: ClientSession | null = null): Promise<void> {
  if (!isObjectIdString(conversationId)) throw new NotFoundError("Conversation not found.");
  const text = clipMessageBody(normalizeMessageBody(body));
  if (!text) throw new ValidationError("A system message needs text.");

  const write = async (transaction: ClientSession | null): Promise<void> => {
    await connectDB();
    const conversation = await ConversationModel.findById(conversationId).select({ _id: 1, isDemo: 1 }).session(transaction).lean();
    if (!conversation) throw new NotFoundError("Conversation not found.");
    const [message] = await MessageModel.create(
      [{ conversation: conversation._id, kind: "SYSTEM", sender: null, body: text, attachments: [], isDemo: conversation.isDemo }],
      { session: transaction },
    );
    if (!message) throw new Error("messaging.post_system_message: the message was not stored");
    await ConversationModel.updateOne(
      { _id: conversation._id },
      { $set: { lastMessage: { body: messagePreview(text), sender: null, at: message.createdAt }, lastMessageAt: message.createdAt } },
      { session: transaction ?? undefined },
    );
  };

  if (session) await write(session);
  else await withTransaction(write);
}

interface MemberRecord {
  _id: Types.ObjectId;
  fullName: string;
  role: Actor["role"];
  status: string;
  isDemo: boolean;
  deletedAt?: Date | null;
}

async function loadMember(userId: string): Promise<MemberRecord> {
  if (!isObjectIdString(userId)) throw new NotFoundError(MEMBER_NOT_FOUND);
  await connectDB();
  const user = await UserModel.findById(userId).select({ fullName: 1, role: 1, status: 1, isDemo: 1, deletedAt: 1 }).lean<MemberRecord>();
  if (!user || user.deletedAt || !isMessagingRole(user.role ?? null)) throw new NotFoundError(MEMBER_NOT_FOUND);
  return user;
}

/** Both people are the two parties of a record (in either role). */
function isPair(a: Types.ObjectId, b: Types.ObjectId, x: Types.ObjectId, y: Types.ObjectId): boolean {
  return (a.equals(x) && b.equals(y)) || (a.equals(y) && b.equals(x));
}

function pairFilter(a: Types.ObjectId, b: Types.ObjectId) {
  return { $or: [{ client: a, freelancer: b }, { client: b, freelancer: a }] };
}

/**
 * Direct messages start from a member's profile (§24 `/freelancers/[username]`):
 * the other person has a public freelancer profile, or the two already share
 * a conversation, proposal, invitation or contract.
 */
async function assertCanMessageDirectly(actorId: Types.ObjectId, other: MemberRecord): Promise<void> {
  if (other.role === "FREELANCER" && (await FreelancerProfileModel.exists({ user: other._id, visibility: "PUBLIC" }))) return;
  const [conversation, proposal, invitation, contract] = await Promise.all([
    ConversationModel.exists({ participants: { $all: [actorId, other._id] } }),
    ProposalModel.exists(pairFilter(actorId, other._id)),
    JobInvitationModel.exists(pairFilter(actorId, other._id)),
    ContractModel.exists(pairFilter(actorId, other._id)),
  ]);
  if (conversation || proposal || invitation || contract) return;
  throw new ForbiddenError("You can message this member about a job, proposal or contract you share, or from their public profile.");
}

/** The context's records exist and the two people are its parties; returns the full references and the realm. */
async function resolveContext(
  actor: Actor,
  other: MemberRecord,
  context: StartConversationInput["context"],
): Promise<{ context: EnsureConversationInput["context"]; isDemo: boolean }> {
  const me = toObjectId(actor.id);
  const notFound = new NotFoundError("We couldn't find what this conversation is about.");
  switch (context.type) {
    case "DIRECT":
      await assertCanMessageDirectly(me, other);
      return { context: { type: "DIRECT" }, isDemo: other.isDemo };
    case "PROPOSAL": {
      const proposal = context.proposalId
        ? await ProposalModel.findById(context.proposalId).select({ job: 1, client: 1, freelancer: 1, isDemo: 1 }).lean()
        : null;
      if (!proposal || !isPair(me, other._id, proposal.client, proposal.freelancer)) throw notFound;
      return {
        context: { type: "PROPOSAL", proposalId: proposal._id.toHexString(), jobId: proposal.job.toHexString() },
        isDemo: proposal.isDemo,
      };
    }
    case "CONTRACT": {
      const contract = context.contractId
        ? await ContractModel.findById(context.contractId).select({ job: 1, proposal: 1, client: 1, freelancer: 1, isDemo: 1 }).lean()
        : null;
      if (!contract || !isPair(me, other._id, contract.client, contract.freelancer)) throw notFound;
      return {
        context: {
          type: "CONTRACT",
          contractId: contract._id.toHexString(),
          proposalId: contract.proposal.toHexString(),
          jobId: contract.job.toHexString(),
        },
        isDemo: contract.isDemo,
      };
    }
    case "INVITATION": {
      const invitation = context.jobId
        ? await JobInvitationModel.findOne({ job: toObjectId(context.jobId), ...pairFilter(me, other._id) })
            .select({ job: 1, isDemo: 1 })
            .lean()
        : null;
      if (!invitation) throw notFound;
      return { context: { type: "INVITATION", jobId: invitation.job.toHexString() }, isDemo: invitation.isDemo };
    }
  }
}

/**
 * Opens (or finds) the conversation between the actor and another member
 * (MessageButton, §22). The context must be one both people belong to; the
 * conversation's realm comes from it, and real and demo accounts never meet.
 */
export async function startConversation(actor: Actor, input: StartConversationInput): Promise<{ conversationId: string }> {
  assertCanMessage(actor);
  if (input.userId.toLowerCase() === actor.id.toLowerCase()) throw new ValidationError("You can't start a conversation with yourself.");
  const other = await loadMember(input.userId);
  assertSameDataRealm(actor, { isDemo: other.isDemo });
  if (other.status !== "ACTIVE") throw new ForbiddenError(NOT_ACTIVE(other.fullName));
  const resolved = await resolveContext(actor, other, input.context);
  assertSameDataRealm(actor, { isDemo: resolved.isDemo });
  const conversation = await ensureConversation({
    participantIds: [actor.id, other._id.toHexString()],
    context: resolved.context,
    isDemo: resolved.isDemo,
  });
  logger.info("messaging.conversation_started", { conversationId: conversation.conversationId, type: input.context.type });
  return conversation;
}

/**
 * Adds missing `reads` / `unread` entries for the participants (conversations
 * created outside `ensureConversation`, e.g. imported data), so the
 * positional updates below always find their element. Conditional, so
 * concurrent calls never add duplicates.
 */
async function ensureParticipantEntries(conversation: LeanConversation, session: ClientSession | null): Promise<void> {
  for (const user of conversation.participants) {
    if (!conversation.unread?.some((entry) => entry.user.equals(user))) {
      await ConversationModel.updateOne(
        { _id: conversation._id, "unread.user": { $ne: user } },
        { $push: { unread: { user, count: 0 } } },
        { session: session ?? undefined },
      );
    }
    if (!conversation.reads?.some((entry) => entry.user.equals(user))) {
      await ConversationModel.updateOne(
        { _id: conversation._id, "reads.user": { $ne: user } },
        { $push: { reads: { user, lastReadAt: conversation.createdAt ?? new Date(0) } } },
        { session: session ?? undefined },
      );
    }
  }
}

function notificationBody(body: string, attachmentCount: number): string {
  const preview = messagePreview(body);
  if (preview) return preview;
  return attachmentCount === 1 ? "Sent you a file." : `Sent you ${attachmentCount} files.`;
}

/** Sends a message as the actor (see the module comment for every check). Returns the stored message. */
export async function sendMessage(actor: Actor, input: SendMessageInput): Promise<MessageDTO> {
  assertCanMessage(actor);
  await assertRateLimit(`messaging:send:user:${actor.id}`, MESSAGE_RATE_LIMIT);
  const conversation = await loadParticipantConversation(actor.id, input.conversationId);
  assertSameDataRealm(actor, conversation);

  const me = toObjectId(actor.id);
  const otherId = otherParticipantOf(conversation, actor.id);
  const other = await UserModel.findById(otherId).select({ fullName: 1, role: 1, status: 1, deletedAt: 1 }).lean();
  if (!other || other.deletedAt || other.status !== "ACTIVE") throw new ForbiddenError(NOT_ACTIVE(other?.fullName ?? "This member"));

  const body = normalizeMessageBody(input.body);
  const attachments = await getOwnedFileRefs(actor, input.attachmentIds, { purposes: ["MESSAGE_ATTACHMENT"], field: "attachmentIds" });
  if (!body && attachments.length === 0) throw new ValidationError(undefined, { body: ["Write a message or attach a file."] });
  if (body.length > MESSAGE_BODY_MAX) throw new ValidationError(undefined, { body: [`Keep messages to ${MESSAGE_BODY_MAX} characters or fewer.`] });

  await ensureParticipantEntries(conversation, null);
  const conversationId = conversation._id.toHexString();
  const recipientLink = conversationHref(other.role ?? null, conversationId);

  const stored = await withTransaction(async (session) => {
    const [message] = await MessageModel.create(
      [
        {
          conversation: conversation._id,
          kind: "USER",
          sender: me,
          body,
          attachments: attachments.map((ref) => ({ ...ref, file: toObjectId(ref.file) })),
          isDemo: conversation.isDemo,
        },
      ],
      { session },
    );
    if (!message) throw new Error("messaging.send: the message was not stored");
    const at = message.createdAt;

    // One update: preview, ordering, the recipient's unread count and the sender's own read state.
    const updated = await ConversationModel.findOneAndUpdate(
      { _id: conversation._id, participants: me },
      {
        $set: {
          lastMessage: { body: messagePreview(body, attachments), sender: me, at },
          lastMessageAt: at,
          "unread.$[mine].count": 0,
        },
        $max: { "reads.$[mine].lastReadAt": at },
        $inc: { "unread.$[theirs].count": 1 },
      },
      {
        arrayFilters: [{ "mine.user": me }, { "theirs.user": otherId }],
        returnDocument: "after",
        session,
        projection: { unread: 1 },
      },
    ).lean();
    if (!updated) throw new ConflictError("This conversation changed a moment ago. Refresh and try again.");

    if (attachments.length > 0) {
      await attachFileContext(actor, attachments.map((ref) => ref.file), { type: "CONVERSATION", id: conversationId }, session);
    }

    const recipientUnread = updated.unread.find((entry) => entry.user.equals(otherId))?.count ?? 0;
    if (recipientUnread === 1) {
      await notify({
        userId: otherId.toHexString(),
        type: "MESSAGE_RECEIVED",
        title: `New message from ${actor.fullName}`,
        body: notificationBody(body, attachments.length),
        ...(recipientLink ? { link: recipientLink } : {}),
        data: { conversationId },
        isDemo: conversation.isDemo,
        email: { subject: `New message from ${actor.fullName}`, category: "MESSAGES" },
        session,
      });
    }
    return message.toObject<LeanMessage>();
  });

  logger.info("messaging.message_sent", { conversationId, messageId: stored._id.toHexString(), attachments: attachments.length });
  return toMessageDTO(stored);
}

/**
 * Marks the conversation read for the actor: `lastReadAt` moves forward (it
 * never goes back) and their unread count becomes 0. The "new message"
 * notifications for this conversation are marked read too. Never in a
 * support view.
 */
export async function markConversationRead(actor: Actor, conversationId: string): Promise<{ readAt: string; changed: boolean }> {
  if (actor.supportView) throw new ReadOnlyError();
  if (!isMessagingRole(actor.role)) throw new ForbiddenError("Only client and freelancer accounts have conversations.");
  const conversation = await loadParticipantConversation(actor.id, conversationId);
  const me = toObjectId(actor.id);
  const unread = conversation.unread?.find((entry) => entry.user.equals(me))?.count ?? 0;
  const lastReadAt = conversation.reads?.find((entry) => entry.user.equals(me))?.lastReadAt ?? null;
  if (unread === 0 && lastReadAt && lastReadAt.getTime() >= conversation.lastMessageAt.getTime()) {
    return { readAt: toIso(lastReadAt), changed: false };
  }

  await ensureParticipantEntries(conversation, null);
  const now = new Date();
  await ConversationModel.updateOne(
    { _id: conversation._id, participants: me },
    { $set: { "unread.$[mine].count": 0 }, $max: { "reads.$[mine].lastReadAt": now } },
    { arrayFilters: [{ "mine.user": me }] },
  );

  const stale = await NotificationModel.find({ user: me, type: "MESSAGE_RECEIVED", readAt: null, "data.conversationId": conversation._id.toHexString() })
    .select({ _id: 1 })
    .limit(100)
    .lean();
  if (stale.length > 0) await markNotificationsRead(actor, stale.map((notification) => notification._id.toHexString()));
  return { readAt: toIso(now), changed: true };
}
