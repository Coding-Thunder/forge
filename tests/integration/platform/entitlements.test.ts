import { describe, expect, it, vi } from "vitest";
import { absoluteUrl, env, isPaymentsConfigured, razorpayConfig, razorpayState, resetEnvCache } from "@/lib/env";
import {
  NO_MEMBERSHIP,
  assertCanOpenJob,
  assertCanSubmitProposal,
  countProposalsThisMonth,
  countedMembershipEnvironments,
  currentPaymentEnvironment,
  getEntitlements,
  getMembership,
  kolkataMonthRange,
} from "@/server/billing/entitlements";
import { ForbiddenError, MembershipRequiredError, PlanLimitError } from "@/server/errors";
import { SubscriptionModel } from "@/server/models/subscription";
import type { UserDocument } from "@/server/models/user";
import { RAZORPAY_WEBHOOK_PATH, formatRazorpayConfiguration, razorpayConfigurationFor } from "@/server/payments/configuration";
import { getPaymentConfiguration } from "@/server/services/admin/payments";
import { setupTestDatabase } from "../../helpers/db";
import { catchError } from "../../helpers/errors";
import {
  actorFromUser,
  createAdminUser,
  createClientUser,
  createFreelancerUser,
  createJob,
  createPlatformSettings,
  createProposal,
  createTransaction,
  daysFromNow,
} from "../../factories";
import { grantMembership } from "../auth/helpers";

setupTestDatabase();

function subjectOf(user: UserDocument) {
  return { id: user._id.toHexString(), role: user.role ?? null, isDemo: Boolean(user.isDemo) };
}

const HOUR = 60 * 60 * 1000;

/**
 * A real production deployment (NODE_ENV=production without
 * FORGE_ALLOW_DEV_SERVICES_IN_PRODUCTION) holding Razorpay keys of one mode.
 * Fixture values only; the database stays the Vitest one (MONGODB_DB_NAME is
 * set by the test setup).
 */
function stubRealProduction(mode: "live" | "test"): void {
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("FORGE_ALLOW_DEV_SERVICES_IN_PRODUCTION", "false");
  vi.stubEnv("APP_URL", "https://forge.example.test");
  vi.stubEnv("EMAIL_TRANSPORT", "resend");
  vi.stubEnv("RESEND_API_KEY", "re_fixture_not_a_key");
  vi.stubEnv("STORAGE_DRIVER", "s3");
  vi.stubEnv("S3_PUBLIC_URL", "https://files.forge.example.test");
  vi.stubEnv("S3_BUCKET", "forge-fixture");
  vi.stubEnv("S3_ACCESS_KEY", "fixture-access-key");
  vi.stubEnv("S3_SECRET_KEY", "fixture-secret-key");
  vi.stubEnv("CRON_SECRET", "forge-fixture-cron-secret-000001");
  vi.stubEnv("RAZORPAY_KEY_ID", `rzp_${mode}_entitlements`);
  vi.stubEnv("RAZORPAY_KEY_SECRET", `${mode}-secret-for-tests`);
  vi.stubEnv("RAZORPAY_WEBHOOK_SECRET", `${mode}-webhook-secret-for-tests`);
  resetEnvCache();
}

describe("kolkataMonthRange", () => {
  it("uses the calendar month in India", () => {
    // 00:30 on 1 December in Kolkata is still 30 November in UTC.
    const range = kolkataMonthRange(new Date("2026-11-30T19:00:00Z"));
    expect(range.start.toISOString()).toBe("2026-11-30T18:30:00.000Z");
    expect(range.end.toISOString()).toBe("2026-12-31T18:30:00.000Z");
    const before = kolkataMonthRange(new Date("2026-11-30T18:29:59Z"));
    expect(before.start.toISOString()).toBe("2026-10-31T18:30:00.000Z");
  });
});

describe("getMembership", () => {
  it("exempts staff and demo accounts without looking at payments", async () => {
    expect(await getMembership(subjectOf(await createAdminUser()))).toMatchObject({ status: "STAFF", hasAccess: true });
    expect(await getMembership(subjectOf(await createClientUser({ isDemo: true })))).toMatchObject({
      status: "DEMO",
      hasAccess: true,
    });
    expect(await getMembership({ id: "not-an-id", role: "CLIENT", isDemo: false })).toEqual(NO_MEMBERSHIP);
  });

  it("is ACTIVE only for a paid or complimentary period that has not ended", async () => {
    const paid = await createFreelancerUser();
    const periodEnd = daysFromNow(20);
    const subscription = await grantMembership(paid._id, { plan: "ANNUAL", currentPeriodEnd: periodEnd, cancelAtPeriodEnd: true });
    expect(await getMembership(subjectOf(paid))).toEqual({
      status: "ACTIVE",
      hasAccess: true,
      plan: "ANNUAL",
      source: "PAYMENT",
      subscriptionId: subscription._id.toHexString(),
      periodEnd: periodEnd.toISOString(),
      cancelAtPeriodEnd: true,
      renewalDueSoon: false,
      pendingTransactionId: null,
    });

    const gifted = await createClientUser();
    await grantMembership(gifted._id, { currentPeriodEnd: daysFromNow(2), source: "COMPLIMENTARY", environment: "NONE" });
    expect(await getMembership(subjectOf(gifted))).toMatchObject({ status: "ACTIVE", source: "COMPLIMENTARY", renewalDueSoon: true });
  });

  it("never counts unsourced or demo subscriptions for a real account", async () => {
    const user = await createClientUser();
    const legacy = await grantMembership(user._id);
    await SubscriptionModel.collection.updateOne({ _id: legacy._id }, { $unset: { source: "" } });
    await grantMembership(user._id, { isDemo: true });
    expect(await getMembership(subjectOf(user))).toEqual(NO_MEMBERSHIP);
  });

  it("never mixes payment environments with the wrong keys", async () => {
    // Live keys are honoured only by a real production deployment (§21), so
    // this case runs with a production environment.
    stubRealProduction("live");
    try {
      expect(currentPaymentEnvironment()).toBe("LIVE");
      expect(countedMembershipEnvironments()).toEqual(["LIVE", "NONE"]);
      const tested = await createFreelancerUser();
      await grantMembership(tested._id);
      expect(await getMembership(subjectOf(tested))).toMatchObject({ status: "NONE", hasAccess: false });
      const gifted = await createClientUser();
      await grantMembership(gifted._id, { source: "COMPLIMENTARY", environment: "NONE" });
      expect(await getMembership(subjectOf(gifted))).toMatchObject({ status: "ACTIVE", source: "COMPLIMENTARY" });
    } finally {
      vi.unstubAllEnvs();
      resetEnvCache();
    }
    expect(currentPaymentEnvironment()).toBeNull();
    expect(countedMembershipEnvironments()).toEqual(["TEST", "LIVE", "NONE"]);
  });

  it("never counts test payments in a real production deployment that holds test keys", async () => {
    // A real production deployment ignores test keys (§21, "test-keys-ignored"),
    // so a membership bought with a Razorpay test card never gives access there.
    stubRealProduction("test");
    try {
      expect(razorpayState()).toBe("test-keys-ignored");
      expect(razorpayConfig()).toBeNull();
      expect(isPaymentsConfigured()).toBe(false);
      expect(currentPaymentEnvironment()).toBeNull();
      expect(countedMembershipEnvironments()).toEqual(["LIVE", "NONE"]);

      const tested = await createFreelancerUser({ membership: "none" });
      await grantMembership(tested._id);
      expect((await SubscriptionModel.findOne({ user: tested._id }).lean())?.environment).toBe("TEST");
      expect(await getMembership(subjectOf(tested))).toMatchObject({ status: "NONE", hasAccess: false });

      // An open test checkout is not a pending payment either.
      const checkingOut = await createClientUser({ membership: "none" });
      await createTransaction({ user: checkingOut._id, status: "CREATED", razorpayPaymentId: undefined, capturedAt: null });
      expect(await getMembership(subjectOf(checkingOut))).toMatchObject({ status: "NONE", hasAccess: false, pendingTransactionId: null });

      const live = await createFreelancerUser({ membership: "none" });
      await grantMembership(live._id, { environment: "LIVE" });
      expect(await getMembership(subjectOf(live))).toMatchObject({ status: "ACTIVE", hasAccess: true });
      const gifted = await createClientUser({ membership: "none" });
      await grantMembership(gifted._id, { source: "COMPLIMENTARY", environment: "NONE" });
      expect(await getMembership(subjectOf(gifted))).toMatchObject({ status: "ACTIVE", source: "COMPLIMENTARY" });

      // The admin "Payment configuration" panel and `pnpm razorpay:check` report the state.
      const panel = await getPaymentConfiguration(actorFromUser(await createAdminUser()));
      expect(panel).toMatchObject({
        state: "test-keys-ignored",
        title: "Test keys are ignored here",
        keyMode: "test",
        webhookSecretSet: true,
        webhookUrl: "https://forge.example.test/api/webhooks/razorpay",
      });
      expect(panel.explanation).toContain("test payments never give anyone access");
      expect(panel.nextStep).toContain("set RAZORPAY_LIVE_CHECKOUT_ENABLED=true");
      expect(JSON.stringify(panel)).not.toMatch(/rzp_test_entitlements|secret-for-tests/);
      const report = formatRazorpayConfiguration(razorpayConfigurationFor(env(), absoluteUrl(RAZORPAY_WEBHOOK_PATH)));
      expect(report).toContain("State: test-keys-ignored (Test keys are ignored here)");
      expect(report).toContain("Key mode: test");
      expect(report.join("\n")).not.toMatch(/rzp_test_entitlements|secret-for-tests/);
    } finally {
      vi.unstubAllEnvs();
      resetEnvCache();
    }
    expect(currentPaymentEnvironment()).toBeNull();
    expect(countedMembershipEnvironments()).toEqual(["TEST", "LIVE", "NONE"]);
  });

  it("opens test-mode checkout and counts test payments in production with RAZORPAY_LIVE_CHECKOUT_ENABLED", async () => {
    // Owner decision 2026-12-18 (§21): one checkout switch for both key types,
    // so the live site may run Razorpay test mode to try the payment flow before
    // live keys exist. Checkout and access agree.
    stubRealProduction("test");
    vi.stubEnv("RAZORPAY_LIVE_CHECKOUT_ENABLED", "true");
    resetEnvCache();
    try {
      expect(razorpayState()).toBe("ready");
      expect(isPaymentsConfigured()).toBe(true);
      expect(razorpayConfig()).toMatchObject({ mode: "test", checkoutOpen: true });
      expect(currentPaymentEnvironment()).toBe("TEST");
      expect(countedMembershipEnvironments()).toEqual(["TEST", "LIVE", "NONE"]);

      const tested = await createFreelancerUser({ membership: "none" });
      await grantMembership(tested._id);
      expect((await SubscriptionModel.findOne({ user: tested._id }).lean())?.environment).toBe("TEST");
      expect(await getMembership(subjectOf(tested))).toMatchObject({ status: "ACTIVE", hasAccess: true });

      const panel = await getPaymentConfiguration(actorFromUser(await createAdminUser()));
      expect(panel).toMatchObject({ state: "ready", title: "Checkout is open in test mode", keyMode: "test" });
      expect(panel.explanation).toContain("anyone can get a membership");
      expect(JSON.stringify(panel)).not.toMatch(/rzp_test_entitlements|secret-for-tests/);
    } finally {
      vi.unstubAllEnvs();
      resetEnvCache();
    }
    expect(currentPaymentEnvironment()).toBeNull();
  });

  it("reports EXPIRED once the period ends or the membership is revoked", async () => {
    const lapsed = await createFreelancerUser();
    const periodEnd = daysFromNow(-1);
    await grantMembership(lapsed._id, { currentPeriodEnd: periodEnd });
    expect(await getMembership(subjectOf(lapsed))).toMatchObject({
      status: "EXPIRED",
      hasAccess: false,
      plan: "MONTHLY",
      periodEnd: periodEnd.toISOString(),
      renewalDueSoon: false,
    });

    const revoked = await createClientUser();
    await grantMembership(revoked._id, { status: "EXPIRED", currentPeriodEnd: daysFromNow(10) });
    expect(await getMembership(subjectOf(revoked))).toMatchObject({ status: "EXPIRED", hasAccess: false });
  });

  it("follows the latest checkout: PENDING for a day, FAILED when it failed", async () => {
    const user = await createFreelancerUser({ membership: "none" });
    const now = new Date();
    const open = await createTransaction({ user: user._id, status: "PENDING", createdAt: new Date(now.getTime() - 2 * HOUR) });
    expect(await getMembership(subjectOf(user), now)).toMatchObject({
      status: "PENDING",
      hasAccess: false,
      pendingTransactionId: open._id.toHexString(),
    });
    expect(await getMembership(subjectOf(user), new Date(now.getTime() + 23 * HOUR))).toMatchObject({ status: "NONE" });

    await createTransaction({ user: user._id, status: "FAILED", createdAt: new Date(now.getTime() - HOUR) });
    expect(await getMembership(subjectOf(user), now)).toMatchObject({ status: "FAILED", hasAccess: false, pendingTransactionId: null });

    // A payment that went through wins over the failed checkout.
    await grantMembership(user._id);
    expect(await getMembership(subjectOf(user), now)).toMatchObject({ status: "ACTIVE", hasAccess: true });
  });

  it("ignores demo checkouts and other kinds of payment", async () => {
    const user = await createClientUser({ membership: "none" });
    await createTransaction({ user: user._id, status: "PENDING", isDemo: true });
    await createTransaction({ user: user._id, status: "PENDING", kind: "MILESTONE_PAYMENT" });
    expect(await getMembership(subjectOf(user))).toEqual(NO_MEMBERSHIP);
  });
});

describe("proposal usage", () => {
  it("counts proposals submitted this month, including ones re-submitted after withdrawal", async () => {
    const freelancer = await createFreelancerUser();
    const lastMonth = new Date(kolkataMonthRange().start.getTime() - 3 * 24 * HOUR);
    await createProposal({ freelancer: freelancer._id });
    await createProposal({
      freelancer: freelancer._id,
      createdAt: lastMonth,
      statusHistory: [{ status: "SUBMITTED", at: lastMonth, by: freelancer._id }],
    });
    await createProposal({
      freelancer: freelancer._id,
      createdAt: lastMonth,
      statusHistory: [
        { status: "SUBMITTED", at: lastMonth, by: freelancer._id },
        { status: "WITHDRAWN", at: lastMonth, by: freelancer._id },
        { status: "SUBMITTED", at: new Date(), by: freelancer._id },
      ],
    });
    expect(await countProposalsThisMonth(freelancer._id.toHexString())).toBe(2);
  });

  it("does not count a proposal the client takes off the shortlist this month", async () => {
    const freelancer = await createFreelancerUser();
    const lastMonth = new Date(kolkataMonthRange().start.getTime() - 3 * 24 * HOUR);
    await createProposal({
      freelancer: freelancer._id,
      createdAt: lastMonth,
      statusHistory: [
        { status: "SUBMITTED", at: lastMonth, by: freelancer._id },
        { status: "SHORTLISTED", at: lastMonth, by: freelancer._id },
        { status: "SUBMITTED", at: new Date(), by: freelancer._id },
      ],
    });
    expect(await countProposalsThisMonth(freelancer._id.toHexString())).toBe(0);
    expect(await countProposalsThisMonth("not-an-id")).toBe(0);
  });
});

describe("getEntitlements", () => {
  it("combines the membership with member limits and current usage", async () => {
    await createPlatformSettings({ plans: { member: { freelancerProposalsPerMonth: 40, clientOpenJobs: 5 } } });
    const freelancer = await createFreelancerUser({ membership: "none" });
    await createProposal({ freelancer: freelancer._id });
    expect(await getEntitlements(freelancer._id.toHexString())).toEqual({
      ...NO_MEMBERSHIP,
      proposalsPerMonth: 40,
      proposalsUsedThisMonth: 1,
      openJobsLimit: 5,
      openJobsCount: 0,
    });
    await grantMembership(freelancer._id);
    expect(await getEntitlements(freelancer._id.toHexString())).toMatchObject({ status: "ACTIVE", hasAccess: true });
    expect(await getEntitlements("not-an-id")).toMatchObject({ status: "NONE", proposalsUsedThisMonth: 0 });
  });
});

describe("limits", () => {
  it("checks membership first, then the monthly proposal allowance", async () => {
    await createPlatformSettings({ plans: { member: { freelancerProposalsPerMonth: 2 } } });
    const freelancer = await createFreelancerUser({ membership: "none" });
    const actor = actorFromUser(freelancer);
    expect(await catchError(assertCanSubmitProposal(actor))).toBeInstanceOf(MembershipRequiredError);

    await grantMembership(freelancer._id);
    await createProposal({ freelancer: freelancer._id });
    await expect(assertCanSubmitProposal(actor)).resolves.toBeUndefined();
    await createProposal({ freelancer: freelancer._id });
    const error = await catchError(assertCanSubmitProposal(actor));
    expect(error).toBeInstanceOf(PlanLimitError);
    expect((error as PlanLimitError).message).toMatch(/all 2 proposals included in your membership this month/);
    expect(await catchError(assertCanSubmitProposal(actorFromUser(await createClientUser())))).toBeInstanceOf(ForbiddenError);
  });

  it("checks membership first, then the open job limit", async () => {
    await createPlatformSettings({ plans: { member: { clientOpenJobs: 2 } } });
    const client = await createClientUser({ membership: "none" });
    const actor = actorFromUser(client);
    expect(await catchError(assertCanOpenJob(actor))).toBeInstanceOf(MembershipRequiredError);

    await grantMembership(client._id);
    await createJob({ client: client._id });
    await expect(assertCanOpenJob(actor)).resolves.toBeUndefined();
    await createJob({ client: client._id });
    await createJob({ client: client._id, status: "CLOSED" });
    await createJob({ client: client._id, deletedAt: new Date() });
    const error = await catchError(assertCanOpenJob(actor));
    expect(error).toBeInstanceOf(PlanLimitError);
    expect((error as PlanLimitError).message).toMatch(/membership allows 2 open jobs/);
    expect(await catchError(assertCanOpenJob(actorFromUser(await createFreelancerUser())))).toBeInstanceOf(ForbiddenError);
  });

  it("lets demo accounts work inside their limits", async () => {
    const demo = await createClientUser({ isDemo: true });
    await expect(assertCanOpenJob(actorFromUser(demo))).resolves.toBeUndefined();
  });
});
