import { z } from "zod";
import { CONVERSATION_CONTEXT_TYPES } from "@/lib/domain/enums";
import { LIMITS } from "@/lib/domain/limits";
import { objectIdSchema } from "@/lib/validation/common";

/**
 * Messaging schemas and limits (docs/ARCHITECTURE.md §8, §22), shared by the
 * composer (zodResolver) and the server actions, which re-check every input.
 * Isomorphic: no server imports.
 */

export const MESSAGE_BODY_MAX = LIMITS.message.bodyMax;
export const MESSAGE_ATTACHMENTS_MAX = LIMITS.message.attachmentsMax;
/** Messages loaded per request (newest first from the database, shown oldest first). */
export const MESSAGE_PAGE_SIZE = 30;
export const MESSAGE_PAGE_SIZE_MAX = 50;
/** Conversations loaded per request in the list. */
export const CONVERSATION_PAGE_SIZE = 30;
/** The open conversation and the list refresh this often while the tab is visible. */
export const MESSAGES_POLL_INTERVAL_MS = 5_000;
/** Sending is limited per member: 30 messages a minute. */
export const MESSAGE_RATE_LIMIT = { limit: 30, windowSec: 60 } as const;
/** Search text for the conversation list. */
export const CONVERSATION_SEARCH_MAX = 100;

const EMPTY_MESSAGE = "Write a message or attach a file.";

/** Which record a conversation is about. The server derives the rest from it and checks both people belong to it. */
export const conversationContextSchema = z
  .object({
    type: z.enum(CONVERSATION_CONTEXT_TYPES),
    jobId: objectIdSchema.optional(),
    proposalId: objectIdSchema.optional(),
    contractId: objectIdSchema.optional(),
  })
  .superRefine((context, ctx) => {
    if (context.type === "PROPOSAL" && !context.proposalId) {
      ctx.addIssue({ code: "custom", path: ["proposalId"], message: "Choose the proposal this conversation is about." });
    }
    if (context.type === "CONTRACT" && !context.contractId) {
      ctx.addIssue({ code: "custom", path: ["contractId"], message: "Choose the contract this conversation is about." });
    }
    if (context.type === "INVITATION" && !context.jobId) {
      ctx.addIssue({ code: "custom", path: ["jobId"], message: "Choose the job this invitation is for." });
    }
  });

export type ConversationContextInput = z.output<typeof conversationContextSchema>;

export const startConversationSchema = z.object({
  userId: objectIdSchema,
  context: conversationContextSchema,
});

export type StartConversationInput = z.output<typeof startConversationSchema>;

export const sendMessageSchema = z
  .object({
    conversationId: objectIdSchema,
    body: z.string().trim().max(MESSAGE_BODY_MAX, `Keep messages to ${MESSAGE_BODY_MAX} characters or fewer.`),
    attachmentIds: z
      .array(objectIdSchema)
      .max(MESSAGE_ATTACHMENTS_MAX, `Attach at most ${MESSAGE_ATTACHMENTS_MAX} files to one message.`)
      .default([]),
  })
  .superRefine((value, ctx) => {
    if (value.body.length === 0 && value.attachmentIds.length === 0) {
      ctx.addIssue({ code: "custom", path: ["body"], message: EMPTY_MESSAGE });
    }
  });

export type SendMessageInput = z.output<typeof sendMessageSchema>;
export type SendMessageFormValues = z.input<typeof sendMessageSchema>;

export const markConversationReadSchema = z.object({ conversationId: objectIdSchema });

export type MarkConversationReadInput = z.output<typeof markConversationReadSchema>;
