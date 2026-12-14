import type { Types } from "mongoose";
import { describe, expect, it } from "vitest";
import { PROPOSAL_STATUSES, type ProposalStatus } from "@/lib/domain/enums";
import { ForbiddenError } from "@/server/errors";
import { NotificationModel } from "@/server/models/notification";
import { getFreelancerEarningsSummary } from "@/server/services/billing/earnings";
import { getFreelancerDashboard } from "@/server/services/dashboards";
import { getPlatformSettings } from "@/server/services/settings";
import {
  actorFromUser,
  createClientProfile,
  createClientUser,
  createContract,
  createFreelancerUser,
  createJob,
  createJobInvitation,
  createMilestone,
  createProposal,
  createReview,
  createSavedJob,
  createTransaction,
  daysFromNow,
} from "../../factories";
import { setupTestDatabase } from "../../helpers/db";

/**
 * The freelancer dashboard service (F9) on fixture data: counts scoped to the
 * viewer, earnings kept apart, demo and real data separated, weekly buckets in
 * Asia/Kolkata, the activity feed and an empty account.
 */

setupTestDatabase();

/** Wednesday 16 Dec 2026, 12:00 in India. The current week starts Monday 14 Dec 00:00 IST (13 Dec 18:30 UTC). */
const NOW = new Date("2026-12-16T06:30:00.000Z");

function historyFor(status: ProposalStatus, by: Types.ObjectId, at: Date) {
  const later = new Date(at.getTime() + 60_000);
  if (status === "SUBMITTED") return [{ status, at, by }];
  return [
    { status: "SUBMITTED" as const, at, by },
    { status, at: later, by },
  ];
}

describe("getFreelancerDashboard", () => {
  it("counts only the freelancer's own proposals, projects, saved jobs and invitations", async () => {
    const freelancer = await createFreelancerUser();
    const other = await createFreelancerUser();
    const client = await createClientUser();

    for (const status of PROPOSAL_STATUSES) {
      const job = await createJob({ client: client._id });
      await createProposal({ job: job._id, freelancer: freelancer._id, status, statusHistory: historyFor(status, freelancer._id, daysFromNow(-2)) });
    }
    await createProposal({ freelancer: other._id });
    await createProposal({ freelancer: other._id, status: "SHORTLISTED" });

    await createContract({ client: client._id, freelancer: freelancer._id, status: "ACTIVE" });
    await createContract({ client: client._id, freelancer: freelancer._id, status: "DISPUTED" });
    await createContract({ client: client._id, freelancer: freelancer._id, status: "COMPLETED", completedAt: new Date() });
    await createContract({ client: client._id, freelancer: freelancer._id, status: "PENDING_ACCEPTANCE" });
    await createContract({ client: client._id, freelancer: freelancer._id, status: "CANCELLED" });
    await createContract({ client: client._id, freelancer: other._id, status: "ACTIVE" });

    await createSavedJob({ user: freelancer._id });
    await createSavedJob({ user: freelancer._id });
    await createSavedJob({ user: other._id });

    await createJobInvitation({ freelancer: freelancer._id });
    await createJobInvitation({ freelancer: freelancer._id, expiresAt: daysFromNow(-1) });
    await createJobInvitation({ freelancer: freelancer._id, status: "DECLINED" });
    await createJobInvitation({ freelancer: other._id });

    const dashboard = await getFreelancerDashboard(actorFromUser(freelancer));

    expect(dashboard.isDemo).toBe(false);
    expect(dashboard.proposals).toEqual({
      total: 5,
      byStatus: { SUBMITTED: 1, SHORTLISTED: 1, ACCEPTED: 1, REJECTED: 1, WITHDRAWN: 1 },
    });
    expect(dashboard.projects).toEqual({ active: 2, completed: 1, offers: 1 });
    expect(dashboard.savedJobs).toBe(2);
    expect(dashboard.invitations).toBe(1);
    const settings = await getPlatformSettings();
    expect(dashboard.usage).toEqual({
      ok: true,
      data: { used: 5, limit: settings.plans.member.freelancerProposalsPerMonth, resetsAt: expect.any(String) },
    });
  });

  it("shows money paid through FORGE and money recorded outside FORGE separately, never summed", async () => {
    const freelancer = await createFreelancerUser();
    const other = await createFreelancerUser();
    const client = await createClientUser();

    const onPlatform = await createContract({ client: client._id, freelancer: freelancer._id, paymentMode: "RAZORPAY" });
    const paid = await createMilestone({ contract: onPlatform._id, amount: 300_000, status: "APPROVED", payment: { status: "PAID_ON_PLATFORM" } });
    await createTransaction({
      user: client._id,
      counterparty: freelancer._id,
      kind: "MILESTONE_PAYMENT",
      amount: 300_000,
      refs: { contract: onPlatform._id, milestone: paid._id },
    });
    const offPlatform = await createContract({ client: client._id, freelancer: freelancer._id, paymentMode: "OFF_PLATFORM" });
    await createMilestone({ contract: offPlatform._id, amount: 100_000, status: "APPROVED", payment: { status: "CONFIRMED_OFF_PLATFORM" } });
    await createMilestone({ contract: offPlatform._id, amount: 50_000, status: "APPROVED", payment: { status: "RECORDED_OFF_PLATFORM" } });
    await createMilestone({ contract: offPlatform._id, amount: 200_000, status: "APPROVED", payment: { status: "UNPAID" } });
    await createTransaction({ user: client._id, counterparty: other._id, kind: "MILESTONE_PAYMENT", amount: 999_000 });

    const dashboard = await getFreelancerDashboard(actorFromUser(freelancer));

    expect(dashboard.earnings).toEqual({
      ok: true,
      data: {
        paidOnPlatform: 300_000,
        recordedOffPlatform: 100_000,
        pendingPayments: 250_000,
        approvedUnpaid: 200_000,
        awaitingConfirmation: 50_000,
        isDemo: false,
      },
    });
    const summary = await getFreelancerEarningsSummary(freelancer._id.toHexString());
    expect(dashboard.earnings.ok && dashboard.earnings.data.paidOnPlatform).toBe(summary.paidOnPlatform);
    expect(dashboard.earnings.ok && dashboard.earnings.data.recordedOffPlatform).toBe(summary.confirmedOffPlatform);
    expect(Object.values(dashboard.earnings.ok ? dashboard.earnings.data : {})).not.toContain(400_000);
  });

  it("buckets proposals sent by Monday-to-Sunday weeks in India, counting each submission once", async () => {
    const freelancer = await createFreelancerUser();
    const other = await createFreelancerUser();
    const by = freelancer._id;
    const at = (iso: string) => new Date(iso);

    // Sunday 13 Dec 23:50 IST: still the week of 7 Dec.
    await createProposal({ freelancer: by, createdAt: at("2026-12-13T18:20:00Z"), statusHistory: [{ status: "SUBMITTED", at: at("2026-12-13T18:20:00Z"), by }] });
    // Monday 14 Dec 00:10 IST: the current week.
    await createProposal({ freelancer: by, createdAt: at("2026-12-13T18:40:00Z"), statusHistory: [{ status: "SUBMITTED", at: at("2026-12-13T18:40:00Z"), by }] });
    // Sent on 2 Nov, withdrawn, sent again on 17 Nov: counts in both weeks.
    await createProposal({
      freelancer: by,
      status: "SUBMITTED",
      createdAt: at("2026-11-02T06:00:00Z"),
      statusHistory: [
        { status: "SUBMITTED", at: at("2026-11-02T06:00:00Z"), by },
        { status: "WITHDRAWN", at: at("2026-11-03T06:00:00Z"), by },
        { status: "SUBMITTED", at: at("2026-11-17T06:00:00Z"), by },
      ],
    });
    // Shortlisted, then taken off the shortlist by the client: one submission.
    await createProposal({
      freelancer: by,
      createdAt: at("2026-12-15T06:00:00Z"),
      statusHistory: [
        { status: "SUBMITTED", at: at("2026-12-15T06:00:00Z"), by },
        { status: "SHORTLISTED", at: at("2026-12-15T07:00:00Z"), by },
        { status: "SUBMITTED", at: at("2026-12-15T08:00:00Z"), by },
      ],
    });
    // No history kept: its creation time counts (Tuesday 10 Nov).
    await createProposal({ freelancer: by, createdAt: at("2026-11-10T06:00:00Z"), statusHistory: [] });
    // Before the eight weeks.
    await createProposal({ freelancer: by, createdAt: at("2026-10-20T06:00:00Z"), statusHistory: [{ status: "SUBMITTED", at: at("2026-10-20T06:00:00Z"), by }] });
    // Someone else's, and a record from the other data realm.
    await createProposal({ freelancer: other._id, createdAt: at("2026-12-15T06:00:00Z"), statusHistory: [{ status: "SUBMITTED", at: at("2026-12-15T06:00:00Z"), by: other._id }] });
    await createProposal({
      freelancer: by,
      isDemo: true,
      createdAt: at("2026-12-15T06:00:00Z"),
      statusHistory: [{ status: "SUBMITTED", at: at("2026-12-15T06:00:00Z"), by }],
    });

    const dashboard = await getFreelancerDashboard(actorFromUser(freelancer), { now: NOW });

    expect(dashboard.weekly.map((week) => week.count)).toEqual([0, 1, 1, 1, 0, 0, 1, 2]);
    expect(dashboard.weekly[0]).toMatchObject({ weekStart: "2026-10-25T18:30:00.000Z", label: "26 Oct" });
    expect(dashboard.weekly[7]).toMatchObject({
      weekStart: "2026-12-13T18:30:00.000Z",
      label: "14 Dec",
      rangeLabel: "14 Dec to 20 Dec 2026",
    });
  });

  it("lists the freelancer's latest events, newest first, without anyone else's", async () => {
    const freelancer = await createFreelancerUser();
    const other = await createFreelancerUser();
    const client = await createClientUser();
    await createClientProfile({ user: client._id, companyName: "Saffron Labs" });
    const t = (day: number, hour = 6) => new Date(Date.UTC(2026, 11, day, hour));

    const job = await createJob({ client: client._id, title: "Landing page redesign" });
    const proposal = await createProposal({
      job: job._id,
      freelancer: freelancer._id,
      status: "SHORTLISTED",
      createdAt: t(1),
      statusHistory: [
        { status: "SUBMITTED", at: t(1), by: freelancer._id },
        { status: "SHORTLISTED", at: t(2), by: client._id },
      ],
    });
    const contract = await createContract({
      client: client._id,
      freelancer: freelancer._id,
      title: "Mobile app build",
      status: "ACTIVE",
      statusHistory: [
        { status: "PENDING_ACCEPTANCE", at: t(3), by: client._id },
        { status: "ACTIVE", at: t(4), by: freelancer._id },
      ],
    });
    await createMilestone({
      contract: contract._id,
      title: "First working version",
      status: "APPROVED",
      submission: { note: "Ready for review", links: [], files: [], at: t(5) },
      approval: { at: t(6), by: client._id },
      payment: { status: "RECORDED_OFF_PLATFORM", recordedAt: t(7) },
    });
    const finished = await createContract({
      client: client._id,
      freelancer: freelancer._id,
      title: "Logo refresh",
      status: "COMPLETED",
      completedAt: t(1, 1),
      statusHistory: [{ status: "COMPLETED", at: t(1, 1), by: client._id }],
    });
    await createReview({ contract: finished._id, reviewer: client._id, rating: 4, createdAt: t(8) });

    const secret = await createJob({ title: "Someone else's job" });
    await createProposal({ job: secret._id, freelancer: other._id, createdAt: t(9), statusHistory: [{ status: "SUBMITTED", at: t(9), by: other._id }] });

    const dashboard = await getFreelancerDashboard(actorFromUser(freelancer));
    expect(dashboard.activity.ok).toBe(true);
    const events = dashboard.activity.ok ? dashboard.activity.data : [];

    expect(events.map((event) => event.kind)).toEqual([
      "REVIEW_RECEIVED",
      "PAYMENT_RECORDED_OFF_PLATFORM",
      "MILESTONE_APPROVED",
      "MILESTONE_SUBMITTED",
      "OFFER_ACCEPTED",
      "OFFER_SENT",
      "PROPOSAL_SHORTLISTED",
      "PROPOSAL_SUBMITTED",
    ]);
    expect(events.every((event) => !event.subject.includes("Someone else"))).toBe(true);
    expect(events[0]).toMatchObject({ rating: 4, counterpartyName: "Saffron Labs", subject: "Logo refresh", isDemo: false });
    expect(events[1]).toMatchObject({ detail: "First working version", subject: "Mobile app build", href: `/dashboard/projects/${contract._id.toHexString()}` });
    expect(events[7]).toMatchObject({
      subject: "Landing page redesign",
      href: `/dashboard/applications/${proposal._id.toHexString()}`,
      at: t(1).toISOString(),
    });
  });

  it("separates demo and real data: a showcase account sees only demo records, a real account only real ones", async () => {
    const demoFreelancer = await createFreelancerUser({ isDemo: true });
    const demoClient = await createClientUser({ isDemo: true });
    const realFreelancer = await createFreelancerUser();
    const realClient = await createClientUser();

    const demoJob = await createJob({ client: demoClient._id, isDemo: true });
    await createProposal({ job: demoJob._id, freelancer: demoFreelancer._id, isDemo: true });
    const demoContract = await createContract({ client: demoClient._id, freelancer: demoFreelancer._id, paymentMode: "RAZORPAY", isDemo: true });
    const demoMilestone = await createMilestone({
      contract: demoContract._id,
      amount: 80_000,
      status: "APPROVED",
      payment: { status: "PAID_ON_PLATFORM", recordedAt: new Date() },
      isDemo: true,
    });
    await createTransaction({
      user: demoClient._id,
      counterparty: demoFreelancer._id,
      kind: "MILESTONE_PAYMENT",
      amount: 80_000,
      refs: { contract: demoContract._id, milestone: demoMilestone._id },
      isDemo: true,
    });
    const openDemoJob = await createJob({ client: demoClient._id, isDemo: true, title: "Sample job to recommend" });

    const realJob = await createJob({ client: realClient._id });
    await createProposal({ job: realJob._id, freelancer: realFreelancer._id });
    const openRealJob = await createJob({ client: realClient._id, title: "Real job to recommend" });

    // Records of the other realm attached to each account are never counted.
    await createProposal({ freelancer: demoFreelancer._id, isDemo: false });
    await createProposal({ freelancer: realFreelancer._id, isDemo: true });

    const demo = await getFreelancerDashboard(actorFromUser(demoFreelancer));
    expect(demo.isDemo).toBe(true);
    expect(demo.proposals.total).toBe(1);
    expect(demo.projects.active).toBe(1);
    expect(demo.earnings).toEqual({
      ok: true,
      data: { paidOnPlatform: 80_000, recordedOffPlatform: 0, pendingPayments: 0, approvedUnpaid: 0, awaitingConfirmation: 0, isDemo: true },
    });
    expect(demo.activity.ok && demo.activity.data.length).toBeGreaterThan(0);
    expect(demo.activity.ok && demo.activity.data.every((event) => event.isDemo)).toBe(true);
    const demoRecommended = demo.recommendedJobs.ok ? demo.recommendedJobs.data : [];
    expect(demoRecommended.map((card) => card.id)).toContain(openDemoJob._id.toHexString());
    expect(demoRecommended.map((card) => card.id)).not.toContain(demoJob._id.toHexString());
    expect(demoRecommended.every((card) => card.isDemo)).toBe(true);

    const real = await getFreelancerDashboard(actorFromUser(realFreelancer));
    expect(real.isDemo).toBe(false);
    expect(real.proposals.total).toBe(1);
    expect(real.projects.active).toBe(0);
    expect(real.earnings.ok && real.earnings.data).toMatchObject({ paidOnPlatform: 0, isDemo: false });
    expect(real.activity.ok && real.activity.data.every((event) => !event.isDemo)).toBe(true);
    const realRecommended = real.recommendedJobs.ok ? real.recommendedJobs.data : [];
    expect(realRecommended.map((card) => card.id)).toContain(openRealJob._id.toHexString());
    expect(realRecommended.map((card) => card.id)).not.toContain(realJob._id.toHexString());
    expect(realRecommended.every((card) => !card.isDemo)).toBe(true);
  });

  it("previews the latest five notifications without marking anything read, keeping same-site links only", async () => {
    const freelancer = await createFreelancerUser();
    const other = await createFreelancerUser();
    const base = Date.UTC(2026, 11, 10);
    for (let index = 0; index < 6; index += 1) {
      await NotificationModel.create({
        user: freelancer._id,
        type: "SYSTEM",
        title: `Update ${index}`,
        body: "Something changed.",
        link: index === 5 ? "https://elsewhere.example/phish" : `/dashboard/applications?n=${index}`,
        readAt: index < 4 ? new Date(base) : null,
        createdAt: new Date(base + index * 60_000),
      });
    }
    await NotificationModel.create({ user: other._id, type: "SYSTEM", title: "Not yours", body: "Hidden." });

    const dashboard = await getFreelancerDashboard(actorFromUser(freelancer));

    expect(dashboard.notifications.ok).toBe(true);
    const preview = dashboard.notifications.ok ? dashboard.notifications.data : { unreadCount: -1, latest: [] };
    expect(preview.unreadCount).toBe(2);
    expect(preview.latest.map((item) => item.title)).toEqual(["Update 5", "Update 4", "Update 3", "Update 2", "Update 1"]);
    expect(preview.latest[0]).toMatchObject({ href: null, unread: true });
    expect(preview.latest[1]).toMatchObject({ href: "/dashboard/applications?n=4", unread: true });
    expect(await NotificationModel.countDocuments({ user: freelancer._id, readAt: null })).toBe(2);
  });

  it("gives a new account zeros, eight empty weeks and empty sections", async () => {
    const freelancer = await createFreelancerUser();

    const dashboard = await getFreelancerDashboard(actorFromUser(freelancer), { now: NOW });

    expect(dashboard.proposals.total).toBe(0);
    expect(Object.values(dashboard.proposals.byStatus).every((count) => count === 0)).toBe(true);
    expect(dashboard.projects).toEqual({ active: 0, completed: 0, offers: 0 });
    expect(dashboard.savedJobs).toBe(0);
    expect(dashboard.invitations).toBe(0);
    expect(dashboard.weekly).toHaveLength(8);
    expect(dashboard.weekly.every((week) => week.count === 0)).toBe(true);
    expect(dashboard.activity).toEqual({ ok: true, data: [] });
    expect(dashboard.recommendedJobs).toEqual({ ok: true, data: [] });
    expect(dashboard.notifications).toEqual({ ok: true, data: { unreadCount: 0, latest: [] } });
    expect(dashboard.earnings).toEqual({
      ok: true,
      data: { paidOnPlatform: 0, recordedOffPlatform: 0, pendingPayments: 0, approvedUnpaid: 0, awaitingConfirmation: 0, isDemo: false },
    });
    expect(dashboard.usage.ok && dashboard.usage.data).toMatchObject({ used: 0, resetsAt: "2026-12-31T18:30:00.000Z" });
    expect(dashboard.profile.ok && dashboard.profile.data.percent).toBeLessThan(100);
  });

  it("is only for freelancers", async () => {
    const client = await createClientUser();
    await expect(getFreelancerDashboard(actorFromUser(client))).rejects.toBeInstanceOf(ForbiddenError);
  });
});
