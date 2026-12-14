import { describe, expect, it } from "vitest";
import { ForbiddenError } from "@/server/errors";
import { getClientSpendingSummary } from "@/server/services/billing/earnings";
import { getClientDashboard } from "@/server/services/dashboards";
import { getPlatformSettings } from "@/server/services/settings";
import {
  actorFromUser,
  createClientUser,
  createContract,
  createFreelancerUser,
  createJob,
  createJobInvitation,
  createMilestone,
  createProposal,
  createTransaction,
} from "../../factories";
import { setupTestDatabase } from "../../helpers/db";

/**
 * The client dashboard service (F9) on fixture data: counts scoped to the
 * viewer, spending kept apart, jobs needing attention, demo and real data
 * separated, weekly buckets in Asia/Kolkata and an empty account.
 */

setupTestDatabase();

/** Wednesday 16 Dec 2026, 12:00 in India. */
const NOW = new Date("2026-12-16T06:30:00.000Z");

describe("getClientDashboard", () => {
  it("counts only the client's own jobs, applications and contracts", async () => {
    const client = await createClientUser();
    const other = await createClientUser();

    const open = await createJob({ client: client._id, status: "OPEN" });
    await createJob({ client: client._id, status: "PAUSED" });
    await createJob({ client: client._id, status: "CLOSED" });
    await createJob({ client: client._id, status: "FILLED" });
    await createJob({ client: client._id, status: "DRAFT", publishedAt: null });
    await createJob({ client: client._id, status: "OPEN", deletedAt: new Date() });
    await createJob({ client: other._id, status: "OPEN" });

    await createProposal({ job: open._id, status: "SUBMITTED" });
    await createProposal({ job: open._id, status: "SUBMITTED" });
    await createProposal({ job: open._id, status: "SHORTLISTED" });
    await createProposal({ job: open._id, status: "REJECTED" });
    await createProposal({ job: open._id, status: "WITHDRAWN" });
    await createProposal({ status: "SHORTLISTED" });

    const freelancer = await createFreelancerUser();
    await createContract({ client: client._id, freelancer: freelancer._id, status: "ACTIVE" });
    await createContract({ client: client._id, freelancer: freelancer._id, status: "DISPUTED" });
    await createContract({ client: client._id, freelancer: freelancer._id, status: "PENDING_ACCEPTANCE" });
    await createContract({ client: client._id, freelancer: freelancer._id, status: "COMPLETED", completedAt: new Date() });
    await createContract({ client: other._id, freelancer: freelancer._id, status: "ACTIVE" });

    const dashboard = await getClientDashboard(actorFromUser(client));

    expect(dashboard.isDemo).toBe(false);
    expect(dashboard.jobs).toEqual({ published: 4, open: 1, drafts: 1, paused: 1, closed: 2 });
    expect(dashboard.applications).toEqual({ received: 4, shortlisted: 1, toReview: 2 });
    expect(dashboard.contracts).toEqual({ active: 2, offers: 1, completed: 1 });
    const settings = await getPlatformSettings();
    expect(dashboard.usage).toEqual({ ok: true, data: { used: 1, limit: settings.plans.member.clientOpenJobs, resetsAt: null } });
  });

  it("shows spending through FORGE and spending recorded outside FORGE separately", async () => {
    const client = await createClientUser();
    const other = await createClientUser();
    const freelancer = await createFreelancerUser();

    const onPlatform = await createContract({ client: client._id, freelancer: freelancer._id, paymentMode: "RAZORPAY" });
    const paid = await createMilestone({ contract: onPlatform._id, amount: 300_000, status: "APPROVED", payment: { status: "PAID_ON_PLATFORM" } });
    await createTransaction({
      user: client._id,
      counterparty: freelancer._id,
      kind: "MILESTONE_PAYMENT",
      amount: 300_000,
      refs: { contract: onPlatform._id, milestone: paid._id },
    });
    const offPlatform = await createContract({ client: client._id, freelancer: freelancer._id });
    await createMilestone({ contract: offPlatform._id, amount: 100_000, status: "APPROVED", payment: { status: "CONFIRMED_OFF_PLATFORM" } });
    await createMilestone({ contract: offPlatform._id, amount: 50_000, status: "APPROVED", payment: { status: "RECORDED_OFF_PLATFORM" } });
    await createMilestone({ contract: offPlatform._id, amount: 200_000, status: "APPROVED", payment: { status: "UNPAID" } });
    await createTransaction({ user: other._id, counterparty: freelancer._id, kind: "MILESTONE_PAYMENT", amount: 999_000 });

    const dashboard = await getClientDashboard(actorFromUser(client));

    expect(dashboard.spending).toEqual({
      ok: true,
      data: { paidOnPlatform: 300_000, recordedOffPlatform: 150_000, approvedUnpaid: 200_000, isDemo: false },
    });
    expect(dashboard.spending.ok && dashboard.spending.data).toEqual(await getClientSpendingSummary(client._id.toHexString()));
  });

  it("lists milestones waiting for review and open jobs with new proposals", async () => {
    const client = await createClientUser();
    const freelancer = await createFreelancerUser({ fullName: "Kabir Menon" });

    const active = await createContract({ client: client._id, freelancer: freelancer._id, title: "Data pipeline", status: "ACTIVE" });
    await createMilestone({ contract: active._id, status: "SUBMITTED", submission: { note: "Done", links: [], files: [], at: new Date("2026-12-10T06:00:00Z") } });
    await createMilestone({ contract: active._id, status: "SUBMITTED", submission: { note: "Done", links: [], files: [], at: new Date("2026-12-12T06:00:00Z") } });
    await createMilestone({ contract: active._id, status: "APPROVED" });
    const disputed = await createContract({ client: client._id, freelancer: freelancer._id, status: "DISPUTED" });
    await createMilestone({ contract: disputed._id, status: "SUBMITTED" });

    const open = await createJob({ client: client._id, title: "Brand guidelines" });
    await createProposal({ job: open._id });
    await createProposal({ job: open._id });
    await createProposal({ job: open._id, status: "SHORTLISTED" });
    const closed = await createJob({ client: client._id, status: "CLOSED" });
    await createProposal({ job: closed._id });
    const removed = await createJob({ client: client._id, deletedAt: new Date() });
    await createProposal({ job: removed._id });
    await createProposal();

    const dashboard = await getClientDashboard(actorFromUser(client));

    expect(dashboard.attention).toEqual([
      {
        kind: "MILESTONES_TO_REVIEW",
        id: `contract:${active._id.toHexString()}`,
        contractTitle: "Data pipeline",
        freelancerName: "Kabir Menon",
        count: 2,
        oldestSubmittedAt: "2026-12-10T06:00:00.000Z",
        href: `/client/contracts/${active._id.toHexString()}`,
      },
      {
        kind: "NEW_PROPOSALS",
        id: `job:${open._id.toHexString()}`,
        jobTitle: "Brand guidelines",
        count: 2,
        latestAt: expect.any(String),
        href: `/client/jobs/${open._id.toHexString()}?tab=applicants&status=SUBMITTED`,
      },
    ]);
  });

  it("buckets proposals received by weeks in India and lists the client's own activity", async () => {
    const client = await createClientUser();
    const freelancer = await createFreelancerUser({ fullName: "Diya Nair" });
    const job = await createJob({ client: client._id, title: "Checkout flow audit", publishedAt: new Date("2026-12-01T06:00:00Z") });
    const by = freelancer._id;
    await createProposal({
      job: job._id,
      freelancer: by,
      createdAt: new Date("2026-12-13T18:20:00Z"),
      statusHistory: [{ status: "SUBMITTED", at: new Date("2026-12-13T18:20:00Z"), by }],
    });
    await createProposal({
      job: job._id,
      createdAt: new Date("2026-12-13T18:40:00Z"),
      statusHistory: [{ status: "SUBMITTED", at: new Date("2026-12-13T18:40:00Z"), by }],
    });
    await createProposal({
      createdAt: new Date("2026-12-14T06:00:00Z"),
      statusHistory: [{ status: "SUBMITTED", at: new Date("2026-12-14T06:00:00Z"), by }],
    });
    await createJobInvitation({ job: job._id, freelancer: by, createdAt: new Date("2026-12-02T06:00:00Z") });

    const dashboard = await getClientDashboard(actorFromUser(client), { now: NOW });

    expect(dashboard.weekly.map((week) => week.count)).toEqual([0, 0, 0, 0, 0, 0, 1, 1]);
    const events = dashboard.activity.ok ? dashboard.activity.data : [];
    expect(events.map((event) => event.kind)).toEqual(["PROPOSAL_SUBMITTED", "PROPOSAL_SUBMITTED", "INVITATION_SENT", "JOB_PUBLISHED"]);
    expect(events[1]).toMatchObject({ counterpartyName: "Diya Nair", subject: "Checkout flow audit" });
    expect(events[2]).toMatchObject({ href: `/client/jobs/${job._id.toHexString()}?tab=invite` });
    expect(events[3]).toMatchObject({ href: `/client/jobs/${job._id.toHexString()}`, at: "2026-12-01T06:00:00.000Z" });
  });

  it("separates demo and real data for showcase accounts", async () => {
    const demoClient = await createClientUser({ isDemo: true });
    const realClient = await createClientUser();

    const demoJob = await createJob({ client: demoClient._id, isDemo: true });
    await createProposal({ job: demoJob._id, isDemo: true });
    const demoFreelancer = await createFreelancerUser({ isDemo: true });
    const demoContract = await createContract({ client: demoClient._id, freelancer: demoFreelancer._id, isDemo: true });
    await createMilestone({ contract: demoContract._id, amount: 40_000, status: "APPROVED", payment: { status: "CONFIRMED_OFF_PLATFORM" }, isDemo: true });

    await createJob({ client: realClient._id });
    // Records of the other realm attached to each account are never counted.
    await createJob({ client: demoClient._id, isDemo: false });
    await createJob({ client: realClient._id, isDemo: true });

    const demo = await getClientDashboard(actorFromUser(demoClient));
    expect(demo.isDemo).toBe(true);
    expect(demo.jobs.open).toBe(1);
    expect(demo.applications.received).toBe(1);
    expect(demo.contracts.active).toBe(1);
    expect(demo.spending).toEqual({ ok: true, data: { paidOnPlatform: 0, recordedOffPlatform: 40_000, approvedUnpaid: 0, isDemo: true } });
    expect(demo.activity.ok && demo.activity.data.every((event) => event.isDemo)).toBe(true);

    const real = await getClientDashboard(actorFromUser(realClient));
    expect(real.isDemo).toBe(false);
    expect(real.jobs.open).toBe(1);
    expect(real.applications.received).toBe(0);
    expect(real.contracts.active).toBe(0);
    expect(real.spending.ok && real.spending.data).toMatchObject({ recordedOffPlatform: 0, isDemo: false });
  });

  it("gives a new account zeros, eight empty weeks and empty sections", async () => {
    const client = await createClientUser();

    const dashboard = await getClientDashboard(actorFromUser(client), { now: NOW });

    expect(dashboard.jobs).toEqual({ published: 0, open: 0, drafts: 0, paused: 0, closed: 0 });
    expect(dashboard.applications).toEqual({ received: 0, shortlisted: 0, toReview: 0 });
    expect(dashboard.contracts).toEqual({ active: 0, offers: 0, completed: 0 });
    expect(dashboard.attention).toEqual([]);
    expect(dashboard.weekly).toHaveLength(8);
    expect(dashboard.weekly.every((week) => week.count === 0)).toBe(true);
    expect(dashboard.activity).toEqual({ ok: true, data: [] });
    expect(dashboard.notifications).toEqual({ ok: true, data: { unreadCount: 0, latest: [] } });
    expect(dashboard.spending).toEqual({ ok: true, data: { paidOnPlatform: 0, recordedOffPlatform: 0, approvedUnpaid: 0, isDemo: false } });
    expect(dashboard.usage.ok && dashboard.usage.data.used).toBe(0);
    expect(dashboard.profile.ok && dashboard.profile.data.percent).toBeLessThan(100);
  });

  it("is only for clients", async () => {
    const freelancer = await createFreelancerUser();
    await expect(getClientDashboard(actorFromUser(freelancer))).rejects.toBeInstanceOf(ForbiddenError);
  });
});
