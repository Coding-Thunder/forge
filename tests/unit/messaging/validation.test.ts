import { describe, expect, it } from "vitest";
import {
  conversationContextSchema,
  markConversationReadSchema,
  MESSAGE_ATTACHMENTS_MAX,
  MESSAGE_BODY_MAX,
  sendMessageSchema,
  startConversationSchema,
} from "@/lib/validation/messages";

const ID = "65f0c0ffee0000000000abcd";
const OTHER = "65f0c0ffee0000000000abce";

describe("sendMessageSchema", () => {
  it("accepts text, attachments or both, trimming the text", () => {
    expect(sendMessageSchema.parse({ conversationId: ID, body: "  Hello  " })).toEqual({ conversationId: ID, body: "Hello", attachmentIds: [] });
    expect(sendMessageSchema.parse({ conversationId: ID, body: "", attachmentIds: [OTHER] })).toMatchObject({ attachmentIds: [OTHER] });
  });

  it("needs text or at least one attachment", () => {
    const result = sendMessageSchema.safeParse({ conversationId: ID, body: "   ", attachmentIds: [] });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]).toMatchObject({ path: ["body"], message: "Write a message or attach a file." });
  });

  it("limits the length, the number of attachments and the ids", () => {
    expect(sendMessageSchema.safeParse({ conversationId: ID, body: "x".repeat(MESSAGE_BODY_MAX) }).success).toBe(true);
    expect(sendMessageSchema.safeParse({ conversationId: ID, body: "x".repeat(MESSAGE_BODY_MAX + 1) }).success).toBe(false);
    const tooMany = Array.from({ length: MESSAGE_ATTACHMENTS_MAX + 1 }, () => OTHER);
    expect(sendMessageSchema.safeParse({ conversationId: ID, body: "Hi", attachmentIds: tooMany }).success).toBe(false);
    expect(sendMessageSchema.safeParse({ conversationId: "abc", body: "Hi" }).success).toBe(false);
    expect(sendMessageSchema.safeParse({ conversationId: ID, body: "Hi", attachmentIds: ["nope"] }).success).toBe(false);
  });
});

describe("conversation context", () => {
  it("requires the record each context type is about", () => {
    expect(conversationContextSchema.safeParse({ type: "DIRECT" }).success).toBe(true);
    expect(conversationContextSchema.safeParse({ type: "PROPOSAL", jobId: ID }).success).toBe(false);
    expect(conversationContextSchema.safeParse({ type: "PROPOSAL", proposalId: ID }).success).toBe(true);
    expect(conversationContextSchema.safeParse({ type: "CONTRACT", proposalId: ID }).success).toBe(false);
    expect(conversationContextSchema.safeParse({ type: "CONTRACT", contractId: ID }).success).toBe(true);
    expect(conversationContextSchema.safeParse({ type: "INVITATION" }).success).toBe(false);
    expect(conversationContextSchema.safeParse({ type: "INVITATION", jobId: ID }).success).toBe(true);
    expect(conversationContextSchema.safeParse({ type: "GROUP" }).success).toBe(false);
  });

  it("validates the start and mark-read inputs", () => {
    expect(startConversationSchema.safeParse({ userId: ID, context: { type: "DIRECT" } }).success).toBe(true);
    expect(startConversationSchema.safeParse({ userId: "me", context: { type: "DIRECT" } }).success).toBe(false);
    expect(markConversationReadSchema.safeParse({ conversationId: ID }).success).toBe(true);
    expect(markConversationReadSchema.safeParse({}).success).toBe(false);
  });
});
