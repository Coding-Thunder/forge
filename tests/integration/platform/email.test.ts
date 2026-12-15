import { describe, expect, it, vi } from "vitest";
import { resetEnvCache } from "@/lib/env";
import { withTransaction } from "@/server/db/transaction";
import {
  deliverStaleQueuedEmails,
  emailTemplates,
  isDevOutboxEnabled,
  isUndeliverableAddress,
  queueEmail,
  sendEmail,
  waitForPendingEmails,
} from "@/server/email";
import { EmailOutboxModel } from "@/server/models/email-outbox";
import { setupTestDatabase } from "../../helpers/db";
import { catchError } from "../../helpers/errors";
import { createUser } from "../../factories";

setupTestDatabase();

const message = (to: string) => ({
  to,
  subject: "Your proposal was shortlisted",
  html: "<p>Good news</p>",
  text: "Good news",
  category: "PROPOSALS" as const,
});

describe("sendEmail", () => {
  it("keeps the full message in the development outbox", async () => {
    const result = await sendEmail({ ...message("Asha.Verma@Example.test"), replyTo: "support@forge.test" });
    expect(result.status).toBe("SENT");
    const stored = await EmailOutboxModel.findById(result.outboxId).lean();
    expect(stored).toMatchObject({
      to: "asha.verma@example.test",
      status: "SENT",
      transport: "outbox",
      html: "<p>Good news</p>",
      text: "Good news",
      replyTo: "support@forge.test",
      attempts: 1,
      providerMessageId: null,
    });
    expect(stored?.sentAt).toBeInstanceOf(Date);
  });

  it("skips reserved .invalid addresses, demo users and malformed addresses without storing a body", async () => {
    const demo = await createUser({ isDemo: true, email: "demo.someone.1@example.test" });
    const reserved = await sendEmail(message("someone@demo.forge.invalid"));
    const demoUser = await sendEmail(message(demo.email));
    const malformed = await sendEmail(message("not-an-address"));
    expect([reserved.status, demoUser.status, malformed.status]).toEqual(["SKIPPED", "SKIPPED", "SKIPPED"]);
    const rows = await EmailOutboxModel.find().sort({ createdAt: 1, _id: 1 }).lean();
    expect(rows.map((row) => row.skipReason)).toEqual(["INVALID_DOMAIN", "DEMO_USER", "INVALID_ADDRESS"]);
    expect(rows.every((row) => row.html === "" && row.text === "" && row.attempts === 0)).toBe(true);
  });

  it("recognises the reserved .invalid domain", () => {
    expect(isUndeliverableAddress("a@b.invalid")).toBe(true);
    expect(isUndeliverableAddress("a@INVALID")).toBe(true);
    expect(isUndeliverableAddress("a@invalid.example")).toBe(false);
    expect(isUndeliverableAddress("a@example.com")).toBe(false);
  });
});

describe("queueEmail", () => {
  it("sends nothing when the transaction rolls back and exactly once when it commits", async () => {
    await catchError(
      withTransaction(async (session) => {
        expect(await queueEmail(message("client@example.test"), session)).toBe("QUEUED");
        throw new Error("roll back");
      }),
    );
    await waitForPendingEmails();
    expect(await EmailOutboxModel.countDocuments()).toBe(0);

    await withTransaction(async (session) => {
      expect(await queueEmail(message("client@example.test"), session)).toBe("QUEUED");
    });
    await waitForPendingEmails();
    const rows = await EmailOutboxModel.find().lean();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ status: "SENT", attempts: 1 });
  });

  it("records skips inside the transaction and sends right away without one", async () => {
    await withTransaction(async (session) => {
      expect(await queueEmail(message("someone@demo.forge.invalid"), session)).toBe("SKIPPED");
    });
    expect(await queueEmail(message("client@example.test"), null)).toBe("SENT");
    expect((await EmailOutboxModel.find().lean()).map((row) => row.status).sort()).toEqual(["SENT", "SKIPPED"]);
  });

  it("delivers queued emails that were left behind", async () => {
    const stale = await EmailOutboxModel.create({
      ...message("late@example.test"),
      transport: "outbox",
      status: "QUEUED",
      attempts: 0,
      createdAt: new Date(Date.now() - 10 * 60_000),
    });
    await EmailOutboxModel.create({ ...message("fresh@example.test"), transport: "outbox", status: "QUEUED", attempts: 0 });
    expect(await deliverStaleQueuedEmails()).toBe(1);
    expect(await EmailOutboxModel.findById(stale._id).lean()).toMatchObject({ status: "SENT", attempts: 1 });
    expect(await EmailOutboxModel.findOne({ to: "fresh@example.test" }).lean()).toMatchObject({ status: "QUEUED" });
    // A record is never delivered twice.
    expect(await deliverStaleQueuedEmails(0)).toBe(1);
    expect(await EmailOutboxModel.countDocuments({ status: "SENT" })).toBe(2);
    expect(await deliverStaleQueuedEmails(0)).toBe(0);
  });
});

describe("templates", () => {
  it("escapes user text and drops unsafe links", () => {
    const email = emailTemplates.notification({
      name: "<b>Meera</b>",
      title: "New message from <script>alert(1)</script>",
      body: "Click <a href='x'>here</a>",
      url: "javascript:alert(1)",
    });
    expect(email.html).not.toContain("<script>");
    expect(email.html).toContain("&lt;script&gt;");
    expect(email.html).not.toContain("javascript:");
    expect(email.text).not.toContain("javascript:");
    expect(email.subject).toBe("New message from <script>alert(1)</script>");
  });

  it("links to the app in every template", () => {
    const verify = emailTemplates.verifyEmail({ name: "Meera Iyer", url: "http://localhost:3000/api/auth/verify-email?token=abc" });
    expect(verify.text).toContain("Hi Meera,");
    expect(verify.text).toContain("http://localhost:3000/api/auth/verify-email?token=abc");
    expect(verify.html).toContain('href="http://localhost:3000/api/auth/verify-email?token=abc"');
    const receipt = emailTemplates.receipt({
      name: "Meera Iyer",
      invoiceNumber: "FRG-2026-000001",
      description: "FORGE membership, monthly",
      amountMinor: 7900,
      paidAt: new Date("2026-12-01T10:00:00Z"),
      invoiceUrl: "http://localhost:3000/invoices/abc",
      paymentReference: "pay_RECEIPT0001",
    });
    expect(receipt.subject).toBe("Receipt FRG-2026-000001");
    expect(receipt.text).toContain("Razorpay payment: pay_RECEIPT0001");
    expect(receipt.text).not.toMatch(/test mode/i);
    expect(receipt.text).toContain("http://localhost:3000/invoices/abc");
    const reminder = emailTemplates.renewalReminder({
      name: "Meera Iyer",
      planLabel: "monthly",
      periodEnd: new Date("2026-12-14T10:00:00Z"),
      renewUrl: "http://localhost:3000/membership",
      checkoutOpen: true,
    });
    expect(reminder.subject).toMatch(/^Your FORGE membership ends on /);
    expect(reminder.text).toContain("never charges you automatically");
    expect(reminder.text).toContain("Renew your membership");
    expect(reminder.text).toContain("Open jobs stay listed and can still receive proposals");
    expect(reminder.text).not.toMatch(/\bpause when\b/);
    expect(reminder.html).toContain('href="http://localhost:3000/membership"');

    const closed = emailTemplates.renewalReminder({
      name: "Meera Iyer",
      planLabel: "monthly",
      periodEnd: new Date("2026-12-14T10:00:00Z"),
      renewUrl: "http://localhost:3000/membership",
      checkoutOpen: false,
    });
    expect(closed.text).toContain("Membership checkout is not open yet");
    expect(closed.text).not.toMatch(/renew before|Renew your membership/);
  });
});

describe("development outbox page", () => {
  it("is available outside production and on a developer machine's production build only", () => {
    expect(isDevOutboxEnabled()).toBe(true);
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("EMAIL_TRANSPORT", "resend");
    vi.stubEnv("RESEND_API_KEY", "re_test_fixture");
    vi.stubEnv("STORAGE_DRIVER", "s3");
    vi.stubEnv("S3_PUBLIC_URL", "https://files.forge.example.test");
    vi.stubEnv("S3_BUCKET", "bucket");
    vi.stubEnv("S3_ACCESS_KEY", "key");
    vi.stubEnv("S3_SECRET_KEY", "secret-fixture");
    vi.stubEnv("APP_URL", "https://forge.example");
    vi.stubEnv("CRON_SECRET", "cron-secret-fixture-0000000000");
    resetEnvCache();
    expect(isDevOutboxEnabled()).toBe(false);
    vi.stubEnv("FORGE_ALLOW_DEV_SERVICES_IN_PRODUCTION", "true");
    vi.stubEnv("EMAIL_TRANSPORT", "outbox");
    resetEnvCache();
    expect(isDevOutboxEnabled()).toBe(true);
  });
});
