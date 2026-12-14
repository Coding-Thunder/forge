import { Types } from "mongoose";
import { describe, expect, it } from "vitest";
import {
  clipText,
  contextRefOf,
  decodeMessageCursor,
  encodeMessageCursor,
  messagePreview,
  normalizeMessageBody,
  participantKeyFor,
} from "@/server/services/messaging/keys";
import { contextHrefFor, conversationHref, messagesPathFor } from "@/server/services/messaging/paths";

const A = "65f0c0ffee0000000000000a";
const B = "65f0c0ffee0000000000000b";
const JOB = "65f0c0ffee00000000000101";
const PROPOSAL = "65f0c0ffee00000000002001";
const CONTRACT = "65f0c0ffee00000000003001";

describe("participantKeyFor", () => {
  it("sorts the two ids so either order gives the same key", () => {
    expect(participantKeyFor([B, A], { type: "DIRECT" })).toBe(`${A}:${B}:DIRECT`);
    expect(participantKeyFor([A, B], { type: "DIRECT" })).toBe(participantKeyFor([B, A], { type: "DIRECT" }));
  });

  it("adds the record that identifies the context", () => {
    expect(participantKeyFor([A, B], { type: "PROPOSAL", jobId: JOB, proposalId: PROPOSAL })).toBe(`${A}:${B}:PROPOSAL:${PROPOSAL}`);
    expect(participantKeyFor([A, B], { type: "CONTRACT", jobId: JOB, proposalId: PROPOSAL, contractId: CONTRACT })).toBe(
      `${A}:${B}:CONTRACT:${CONTRACT}`,
    );
    expect(participantKeyFor([A, B], { type: "INVITATION", jobId: JOB })).toBe(`${A}:${B}:INVITATION:${JOB}`);
  });

  it("is case-insensitive in the ids", () => {
    expect(participantKeyFor([A.toUpperCase(), B], { type: "INVITATION", jobId: JOB.toUpperCase() })).toBe(`${A}:${B}:INVITATION:${JOB}`);
  });

  it("names the context record per type", () => {
    expect(contextRefOf({ type: "DIRECT", jobId: JOB })).toBeNull();
    expect(contextRefOf({ type: "PROPOSAL", jobId: JOB, proposalId: PROPOSAL })).toBe(PROPOSAL);
    expect(contextRefOf({ type: "CONTRACT", proposalId: PROPOSAL, contractId: CONTRACT })).toBe(CONTRACT);
    expect(contextRefOf({ type: "INVITATION", jobId: JOB })).toBe(JOB);
  });
});

describe("message text", () => {
  it("normalises line breaks and strips control characters but keeps tabs and new lines", () => {
    expect(normalizeMessageBody("  Hello\r\nthere\rfriend\u0007\t!  ")).toBe("Hello\nthere\nfriend\t!");
    expect(normalizeMessageBody("\u0000\u001f  ")).toBe("");
  });

  it("clips without splitting a surrogate pair and marks the cut", () => {
    expect(clipText("abcdef", 10)).toBe("abcdef");
    expect(clipText("abcdef", 4)).toBe("abc…");
    const emoji = "ab\u{1F600}cd";
    const clipped = clipText(emoji, 4);
    expect(clipped).toBe("ab…");
    expect(clipped.length).toBeLessThanOrEqual(4);
  });

  it("previews the text on one line, at most 140 characters, or what was attached", () => {
    expect(messagePreview("Line one\n\nline   two")).toBe("Line one line two");
    const long = messagePreview("x".repeat(500));
    expect(long).toHaveLength(140);
    expect(long.endsWith("…")).toBe(true);
    expect(messagePreview("", [{ name: "brief.pdf" }])).toBe("Attachment: brief.pdf");
    expect(messagePreview("  ", [{ name: "a.pdf" }, { name: "b.pdf" }])).toBe("2 attachments");
    expect(messagePreview("")).toBe("");
  });
});

describe("message cursors", () => {
  it("round-trip the creation time and id", () => {
    const id = new Types.ObjectId();
    const createdAt = new Date("2026-12-11T09:30:00.123Z");
    const decoded = decodeMessageCursor(encodeMessageCursor(createdAt, id));
    expect(decoded?.createdAt.toISOString()).toBe(createdAt.toISOString());
    expect(decoded?.id.toHexString()).toBe(id.toHexString());
    expect(decodeMessageCursor(encodeMessageCursor(createdAt, id.toHexString()))?.id.equals(id)).toBe(true);
  });

  it("reject anything that encodeMessageCursor did not produce", () => {
    const valid = encodeMessageCursor(new Date(), new Types.ObjectId());
    const malformed = [
      "",
      "not a cursor",
      `${valid}!`,
      Buffer.from("123.xyz").toString("base64url"),
      Buffer.from(`abc.${A}`).toString("base64url"),
      "a".repeat(101),
    ];
    for (const cursor of malformed) {
      expect(decodeMessageCursor(cursor), cursor).toBeNull();
    }
  });
});

describe("messaging links", () => {
  it("point each role to its own messages page", () => {
    expect(messagesPathFor("FREELANCER")).toBe("/dashboard/messages");
    expect(messagesPathFor("CLIENT")).toBe("/client/messages");
    expect(messagesPathFor("ADMIN")).toBeNull();
    expect(messagesPathFor(null)).toBeNull();
    expect(conversationHref("CLIENT", A)).toBe(`/client/messages?c=${A}`);
    expect(conversationHref("SUPER_ADMIN", A)).toBeNull();
  });

  it("link the context to the record for the viewer's role", () => {
    const proposal = { type: "PROPOSAL", jobId: JOB, proposalId: PROPOSAL } as const;
    expect(contextHrefFor("FREELANCER", proposal)).toBe(`/dashboard/applications/${PROPOSAL}`);
    expect(contextHrefFor("CLIENT", proposal)).toBe(`/client/jobs/${JOB}?proposal=${PROPOSAL}`);
    const contract = { type: "CONTRACT", contractId: CONTRACT } as const;
    expect(contextHrefFor("FREELANCER", contract)).toBe(`/dashboard/projects/${CONTRACT}`);
    expect(contextHrefFor("CLIENT", contract)).toBe(`/client/contracts/${CONTRACT}`);
    expect(contextHrefFor("FREELANCER", { type: "INVITATION", jobId: JOB })).toBe("/dashboard/invitations");
    expect(contextHrefFor("CLIENT", { type: "INVITATION", jobId: JOB })).toBe(`/client/jobs/${JOB}`);
    expect(contextHrefFor("CLIENT", { type: "DIRECT" })).toBeNull();
    expect(contextHrefFor("ADMIN", contract)).toBeNull();
  });
});
