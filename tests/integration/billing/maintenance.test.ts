import { NextRequest } from "next/server";
import { describe, expect, it, vi } from "vitest";
import { GET, POST } from "@/app/api/cron/maintenance/route";
import { resetEnvCache } from "@/lib/env";
import { deliverStaleQueuedEmails } from "@/server/email";
import { JobInvitationModel } from "@/server/models/job-invitation";
import { SubscriptionModel } from "@/server/models/subscription";
import { TransactionModel } from "@/server/models/transaction";
import { runMaintenance } from "@/server/services/billing/maintenance";
import { createActor, createJobInvitation, createSubscription, createTransaction, daysFromNow } from "../../factories";
import { setupTestDatabase } from "../../helpers/db";
import { TEST_CRON_SECRET } from "../../helpers/env";

vi.mock("@/server/email", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/server/email")>();
  return { ...actual, deliverStaleQueuedEmails: vi.fn(actual.deliverStaleQueuedEmails) };
});

/**
 * The maintenance run (docs/ARCHITECTURE.md §18, §21) and its cron route:
 * `Authorization: Bearer <CRON_SECRET>` only, 503 when the secret is not set,
 * and one failing job never stops the others.
 */

setupTestDatabase();

/** One membership to expire, one to remind and one stale checkout. */
async function seedDueWork() {
  const { user: lapsed } = await createActor({ role: "FREELANCER" });
  await createSubscription({ user: lapsed._id, currentPeriodEnd: daysFromNow(-1) });
  const { user: ending } = await createActor({ role: "CLIENT" });
  await createSubscription({ user: ending._id, currentPeriodEnd: daysFromNow(2) });
  const { user: abandoned } = await createActor({ role: "CLIENT", membership: "pending" });
  const checkout = await TransactionModel.findOne({ user: abandoned._id }).orFail().lean();
  await TransactionModel.collection.updateOne({ _id: checkout._id }, { $set: { createdAt: new Date(Date.now() - 25 * 60 * 60 * 1000) } });
  return { lapsed };
}

function cronRequest(method: "GET" | "POST", authorization?: string): NextRequest {
  return new NextRequest("http://localhost:3000/api/cron/maintenance", {
    method,
    headers: authorization ? { authorization } : {},
  });
}

describe("runMaintenance", () => {
  it("reports what each job changed, and a second run changes nothing", async () => {
    await seedDueWork();
    const report = await runMaintenance();
    expect(report).toMatchObject({
      expiredMemberships: 1,
      renewalReminders: 1,
      reconciledPayments: 0,
      staleCheckouts: 1,
      expiredInvitations: 0,
      expiredSampleInvitations: 0,
      failed: [],
    });
    expect(Date.parse(report.finishedAt)).toBeGreaterThanOrEqual(Date.parse(report.startedAt));
    expect(await runMaintenance()).toMatchObject({ expiredMemberships: 0, renewalReminders: 0, staleCheckouts: 0, failed: [] });
  });

  it("writes EXPIRED on pending job invitations past their expiry, and only on those, counting sample ones apart", async () => {
    const due = await createJobInvitation({ expiresAt: daysFromNow(-1) });
    const open = await createJobInvitation({ expiresAt: daysFromNow(3) });
    const answered = await createJobInvitation({ expiresAt: daysFromNow(-2), status: "DECLINED" });
    const sample = await createJobInvitation({ expiresAt: daysFromNow(-1), isDemo: true });

    const report = await runMaintenance();
    expect(report).toMatchObject({ expiredInvitations: 1, expiredSampleInvitations: 1, failed: [] });
    expect((await JobInvitationModel.findById(due._id).lean())?.status).toBe("EXPIRED");
    expect((await JobInvitationModel.findById(open._id).lean())?.status).toBe("PENDING");
    expect((await JobInvitationModel.findById(answered._id).lean())?.status).toBe("DECLINED");
    expect((await JobInvitationModel.findById(sample._id).lean())?.status).toBe("EXPIRED");
    expect(await runMaintenance()).toMatchObject({ expiredInvitations: 0, expiredSampleInvitations: 0 });
  });

  it("never fails a sample checkout: sample records never reach Razorpay", async () => {
    await seedDueWork();
    const sample = await createTransaction({ isDemo: true, status: "CREATED", razorpayPaymentId: undefined, capturedAt: null });
    await TransactionModel.collection.updateOne({ _id: sample._id }, { $set: { createdAt: new Date(Date.now() - 25 * 60 * 60 * 1000) } });

    expect(await runMaintenance()).toMatchObject({ staleCheckouts: 1, failed: [] });
    expect((await TransactionModel.findById(sample._id).lean())?.status).toBe("CREATED");
  });

  it("keeps going when one job fails and names it", async () => {
    await seedDueWork();
    vi.mocked(deliverStaleQueuedEmails).mockRejectedValueOnce(new Error("mail provider unavailable"));
    const report = await runMaintenance();
    expect(report).toMatchObject({ expiredMemberships: 1, renewalReminders: 1, staleCheckouts: 1, emailsRetried: 0 });
    expect(report.failed).toEqual(["deliverStaleQueuedEmails"]);
  });
});

describe("/api/cron/maintenance", () => {
  it("answers 401 without the bearer token, a wrong one or another scheme, and changes nothing", async () => {
    const { lapsed } = await seedDueWork();
    for (const authorization of [undefined, "Bearer wrong-token-for-the-cron-route", `Basic ${TEST_CRON_SECRET}`, TEST_CRON_SECRET]) {
      const response = await GET(cronRequest("GET", authorization));
      expect(response.status).toBe(401);
      expect(response.headers.get("www-authenticate")).toBe("Bearer");
      expect(await response.json()).toMatchObject({ error: { code: "UNAUTHENTICATED" } });
    }
    expect((await POST(cronRequest("POST"))).status).toBe(401);
    expect((await SubscriptionModel.findOne({ user: lapsed._id }).lean())?.status).toBe("ACTIVE");
  });

  it("runs the maintenance jobs for GET and POST with the right token", async () => {
    const { lapsed } = await seedDueWork();
    const response = await GET(cronRequest("GET", `Bearer ${TEST_CRON_SECRET}`));
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toMatchObject({ ok: true, expiredMemberships: 1, renewalReminders: 1, staleCheckouts: 1, failed: [] });
    expect((await SubscriptionModel.findOne({ user: lapsed._id }).lean())?.status).toBe("EXPIRED");

    const again = await POST(cronRequest("POST", `bearer ${TEST_CRON_SECRET}`));
    expect(again.status).toBe(200);
    expect(await again.json()).toMatchObject({ ok: true, expiredMemberships: 0 });
  });

  it("answers 500 when a job failed, listing it", async () => {
    await seedDueWork();
    vi.mocked(deliverStaleQueuedEmails).mockRejectedValueOnce(new Error("mail provider unavailable"));
    const response = await POST(cronRequest("POST", `Bearer ${TEST_CRON_SECRET}`));
    expect(response.status).toBe(500);
    expect(await response.json()).toMatchObject({ ok: false, failed: ["deliverStaleQueuedEmails"], expiredMemberships: 1 });
  });

  it("answers 503 while CRON_SECRET is not set", async () => {
    vi.stubEnv("CRON_SECRET", undefined);
    resetEnvCache();
    const response = await GET(cronRequest("GET", `Bearer ${TEST_CRON_SECRET}`));
    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({ error: { code: "UNAVAILABLE" } });
  });
});
