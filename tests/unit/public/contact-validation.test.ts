import { describe, expect, it } from "vitest";
import { CONTACT_TOPICS } from "@/lib/domain/enums";
import {
  CONTACT_RATE_LIMIT,
  CONTACT_TOPIC_OPTIONS,
  contactMessageSchema,
  contactTopicFromQuery,
} from "@/lib/validation/contact";

/** The contact form schema shared by the form and the `contact.send` action. */

const valid = {
  name: "Asha Rao",
  email: "asha@example.com",
  topic: "GENERAL",
  message: "I would like to know how memberships renew.",
} as const;

function fieldErrors(input: Record<string, unknown>): Record<string, string[] | undefined> {
  const result = contactMessageSchema.safeParse(input);
  if (result.success) return {};
  const errors: Record<string, string[]> = {};
  for (const issue of result.error.issues) {
    const key = String(issue.path[0] ?? "");
    errors[key] = [...(errors[key] ?? []), issue.message];
  }
  return errors;
}

describe("contactMessageSchema", () => {
  it("accepts a complete message and normalises it", () => {
    const parsed = contactMessageSchema.parse({
      name: "  Asha Rao  ",
      email: "  Asha@Example.COM ",
      topic: "BILLING",
      message: "   I was charged twice for my membership this month.   ",
    });
    expect(parsed).toEqual({
      name: "Asha Rao",
      email: "asha@example.com",
      topic: "BILLING",
      message: "I was charged twice for my membership this month.",
    });
  });

  it("requires a name of 2 to 120 characters on one line", () => {
    expect(fieldErrors({ ...valid, name: " A " }).name).toEqual(["Enter at least 2 characters."]);
    expect(fieldErrors({ ...valid, name: "a".repeat(121) }).name).toEqual(["Use at most 120 characters."]);
    expect(fieldErrors({ ...valid, name: "Asha\nBcc: someone@example.com" }).name).toEqual(["Enter your name on one line."]);
    expect(fieldErrors({ ...valid, name: "Asha\tRao" }).name).toEqual(["Enter your name on one line."]);
    expect(fieldErrors({ ...valid, name: "a".repeat(120) }).name).toBeUndefined();
  });

  it("requires a valid email address", () => {
    expect(fieldErrors({ ...valid, email: "not-an-email" }).email).toEqual(["Enter a valid email address."]);
    expect(fieldErrors({ ...valid, email: "" }).email).toBeDefined();
  });

  it("only accepts the listed topics", () => {
    expect(fieldErrors({ ...valid, topic: "SALES" }).topic).toEqual(["Choose a topic."]);
    expect(fieldErrors({ ...valid, topic: undefined }).topic).toEqual(["Choose a topic."]);
    for (const topic of CONTACT_TOPICS) expect(fieldErrors({ ...valid, topic })).toEqual({});
  });

  it("requires a message of 20 to 5,000 characters", () => {
    expect(fieldErrors({ ...valid, message: "Too short.          " }).message).toEqual(["Enter at least 20 characters."]);
    expect(fieldErrors({ ...valid, message: "a".repeat(5001) }).message).toEqual(["Use at most 5000 characters."]);
    expect(fieldErrors({ ...valid, message: "a".repeat(5000) }).message).toBeUndefined();
  });

  it("ignores fields the form does not have", () => {
    const parsed = contactMessageSchema.parse({ ...valid, status: "RESOLVED", ip: "10.0.0.1" });
    expect(parsed).toEqual(valid);
  });
});

describe("contact form options", () => {
  it("lists every topic with a label", () => {
    expect(CONTACT_TOPIC_OPTIONS.map((option) => option.value)).toEqual([...CONTACT_TOPICS]);
    for (const option of CONTACT_TOPIC_OPTIONS) expect(option.label.length).toBeGreaterThan(0);
  });

  it("reads a topic from the query string in any case", () => {
    expect(contactTopicFromQuery("billing")).toBe("BILLING");
    expect(contactTopicFromQuery(" Support ")).toBe("SUPPORT");
    expect(contactTopicFromQuery("PRESS")).toBe("PRESS");
    expect(contactTopicFromQuery("refunds")).toBeUndefined();
    expect(contactTopicFromQuery("")).toBeUndefined();
    expect(contactTopicFromQuery(null)).toBeUndefined();
    expect(contactTopicFromQuery(undefined)).toBeUndefined();
  });

  it("allows 5 messages an hour per IP", () => {
    expect(CONTACT_RATE_LIMIT).toEqual({ limit: 5, windowSec: 3600 });
  });
});
