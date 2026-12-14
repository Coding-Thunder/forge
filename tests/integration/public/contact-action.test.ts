import { describe, expect, it, vi } from "vitest";
import { resetEnvCache } from "@/lib/env";
import { sendContactMessageAction } from "@/server/actions/contact";
import { startSupportViewAction } from "@/server/actions/support-view";
import { ContactMessageModel } from "@/server/models/contact-message";
import { EmailOutboxModel } from "@/server/models/email-outbox";
import { createPlatformSettings, type MembershipFixture } from "../../factories";
import { setupTestDatabase } from "../../helpers/db";
import { getRevalidatedPaths } from "../../helpers/next";
import { createPasswordUser, requestFrom, signIn } from "../auth/helpers";

/** The public contact form action (F1): validation, rate limit, storage and the copy to support. */

setupTestDatabase();

const MESSAGE = {
  name: "Asha Rao",
  email: "Asha.Rao@Example.com",
  topic: "BILLING",
  message: "I paid for the annual plan but my billing page still shows the monthly plan.",
} as const;

function useSupportEmail(address: string): void {
  vi.stubEnv("SUPPORT_EMAIL", address);
  resetEnvCache();
}

describe("sending the contact form", () => {
  it("stores the message for the admin team", async () => {
    requestFrom("203.0.113.10");
    const result = await sendContactMessageAction(MESSAGE);
    expect(result).toMatchObject({ ok: true, message: "Message sent. We reply by email." });

    const stored = await ContactMessageModel.find().lean();
    expect(stored).toHaveLength(1);
    expect(stored[0]).toMatchObject({
      name: "Asha Rao",
      email: "asha.rao@example.com",
      topic: "BILLING",
      message: MESSAGE.message,
      status: "NEW",
      ip: "203.0.113.10",
      user: null,
      handledBy: null,
    });
    expect(result.ok && result.data.id).toBe(stored[0]?._id.toHexString());
    expect(getRevalidatedPaths()).toContain("/admin/reports");
  });

  it("returns field errors and stores nothing when the form is invalid", async () => {
    requestFrom("203.0.113.11");
    const result = await sendContactMessageAction({ ...MESSAGE, name: "A", email: "not-an-email", message: "Too short" });
    expect(result).toMatchObject({
      ok: false,
      error: {
        code: "VALIDATION",
        fieldErrors: { name: [expect.any(String)], email: [expect.any(String)], message: [expect.any(String)] },
      },
    });
    expect(await ContactMessageModel.countDocuments()).toBe(0);
    expect(await EmailOutboxModel.countDocuments()).toBe(0);
  });

  it("allows 5 messages an hour from one IP address", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-14T10:00:05Z"));
    requestFrom("203.0.113.12");
    for (let attempt = 0; attempt < 5; attempt += 1) {
      expect((await sendContactMessageAction(MESSAGE)).ok).toBe(true);
    }
    expect(await sendContactMessageAction(MESSAGE)).toMatchObject({ ok: false, error: { code: "RATE_LIMITED" } });
    expect(await ContactMessageModel.countDocuments()).toBe(5);

    // Another address is not affected.
    requestFrom("203.0.113.13");
    expect((await sendContactMessageAction(MESSAGE)).ok).toBe(true);

    // The next hour opens a new window.
    requestFrom("203.0.113.12");
    vi.setSystemTime(new Date("2026-12-14T11:00:01Z"));
    expect((await sendContactMessageAction(MESSAGE)).ok).toBe(true);
    expect(await ContactMessageModel.countDocuments()).toBe(7);
  });
});

describe("the copy to support", () => {
  it("goes to SUPPORT_EMAIL with the sender as reply-to, and nothing goes to the sender", async () => {
    useSupportEmail("help@forge.test");
    requestFrom("203.0.113.20");
    expect((await sendContactMessageAction(MESSAGE)).ok).toBe(true);

    const emails = await EmailOutboxModel.find().lean();
    expect(emails).toHaveLength(1);
    expect(emails[0]).toMatchObject({
      to: "help@forge.test",
      category: "CONTACT",
      status: "SENT",
      transport: "outbox",
      replyTo: "asha.rao@example.com",
      subject: "Contact form: Billing from Asha Rao",
    });
    expect(emails[0]?.text).toContain(MESSAGE.message);
    expect(emails[0]?.text).toContain("Email: asha.rao@example.com");
    expect(await EmailOutboxModel.countDocuments({ to: "asha.rao@example.com" })).toBe(0);
  });

  it("falls back to the support email in the platform settings", async () => {
    await createPlatformSettings({ support: { email: "support@forge.test" } });
    requestFrom("203.0.113.21");
    expect((await sendContactMessageAction(MESSAGE)).ok).toBe(true);
    const emails = await EmailOutboxModel.find().lean();
    expect(emails.map((email) => [email.to, email.category])).toEqual([["support@forge.test", "CONTACT"]]);
  });

  it("prefers SUPPORT_EMAIL over the settings", async () => {
    useSupportEmail("help@forge.test");
    await createPlatformSettings({ support: { email: "support@forge.test" } });
    requestFrom("203.0.113.22");
    expect((await sendContactMessageAction(MESSAGE)).ok).toBe(true);
    const emails = await EmailOutboxModel.find().lean();
    expect(emails.map((email) => email.to)).toEqual(["help@forge.test"]);
  });

  it("is skipped when no support address is configured", async () => {
    requestFrom("203.0.113.23");
    expect((await sendContactMessageAction(MESSAGE)).ok).toBe(true);
    expect(await ContactMessageModel.countDocuments()).toBe(1);
    expect(await EmailOutboxModel.countDocuments()).toBe(0);
  });

  it("keeps the message when the copy cannot be delivered", async () => {
    useSupportEmail("support@forge.invalid");
    requestFrom("203.0.113.24");
    expect((await sendContactMessageAction(MESSAGE)).ok).toBe(true);
    expect(await ContactMessageModel.countDocuments()).toBe(1);
    expect(await EmailOutboxModel.findOne().lean()).toMatchObject({ status: "SKIPPED", category: "CONTACT" });
  });
});

describe("who can send it", () => {
  const WITHOUT_MEMBERSHIP = ["none", "pending", "failed", "expired"] as const satisfies readonly MembershipFixture[];

  it.each(WITHOUT_MEMBERSHIP)("a signed-in account with membership %s can send it, linked to the account", async (membership) => {
    const user = await createPasswordUser({ role: "CLIENT", membership });
    await signIn(user.email);
    requestFrom("203.0.113.30");
    expect((await sendContactMessageAction(MESSAGE)).ok).toBe(true);
    const stored = await ContactMessageModel.findOne().lean();
    expect(stored?.user?.toHexString()).toBe(user.userId);
    // The address typed in the form is kept, even when it differs from the account's.
    expect(stored?.email).toBe("asha.rao@example.com");
  });

  it("is refused during a support view", async () => {
    useSupportEmail("help@forge.test");
    const target = await createPasswordUser({ role: "FREELANCER" });
    const admin = await createPasswordUser({ role: "ADMIN" });
    await signIn(admin.email);
    requestFrom("198.51.100.60");
    expect(
      await startSupportViewAction({ userId: target.userId, reason: "The member asked why their message did not arrive." }),
    ).toMatchObject({ ok: true });

    expect(await sendContactMessageAction(MESSAGE)).toMatchObject({ ok: false, error: { code: "READ_ONLY" } });
    expect(await ContactMessageModel.countDocuments()).toBe(0);
    expect(await EmailOutboxModel.countDocuments({ category: "CONTACT" })).toBe(0);
  });
});
