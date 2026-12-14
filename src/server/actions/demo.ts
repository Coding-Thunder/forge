"use server";

import type { Route } from "next";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { after } from "next/server";
import { isAPIError } from "better-auth/api";
import { demoGenerateSchema, demoResetSchema, demoSeedSchema, demoVerifySchema, showcaseSignInSchema } from "@/components/demo/schemas";
import { pluralize } from "@/lib/format";
import { recordAudit, recordAuditBestEffort } from "@/server/audit";
import { getAuth, signInBlockMessage } from "@/server/auth/auth";
import { postAuthRedirect } from "@/server/auth/redirects";
import { isOnboardingComplete, loadViewerUser } from "@/server/auth/session-user";
import type { Actor } from "@/server/auth/viewer";
import { getMembership } from "@/server/billing/entitlements";
import { ForbiddenError, UnauthenticatedError } from "@/server/errors";
import { logger } from "@/server/logger";
import { assertRateLimit } from "@/server/security/rate-limit";
import {
  abandonPreparedBatch,
  generateAdditionalDemoData,
  prepareDemoGenerate,
  prepareDemoSeed,
  resetDemoData,
  seedDemoData,
  showcaseAvailability,
  showcasePassword,
  verifyDemoData,
  type IntegrityReport,
  type ResetReport,
} from "@/server/seed";
import { createAction, createPublicAction } from "./_lib/action";

/**
 * Demo data actions (F10, docs/DEMO-DATA.md).
 *
 * Admin page (`admin.demo.manage`): seed and generate record a SEEDING batch
 * (after the production-data guard, §27) and write the records in the
 * background with `after()`, so the page can show progress; verify and reset
 * run in the request. Every operation is audited.
 *
 * Login page: `signInAsShowcaseAction` signs a visitor in to one of the two
 * labelled showcase accounts while `features.showcaseLogins` is on and
 * `DEMO_SHOWCASE_PASSWORD` is configured. The password never leaves the server.
 */

const DEMO_DATA_PATH = "/admin/demo-data";
const SHOWCASE_SIGN_IN_FAILED = "We could not open the sample account. Try again in a few minutes.";

async function auditStart(actor: Actor, action: string, batch: { batchId: string; seed: number }, metadata: Record<string, unknown>): Promise<void> {
  try {
    await recordAudit({ actor, action, targetType: "demo_data", targetId: batch.batchId, metadata: { seed: batch.seed, ...metadata } });
  } catch (error) {
    await abandonPreparedBatch(batch.batchId, error);
    throw error;
  }
}

export const startDemoSeedAction = createAction({
  name: "demo.seed",
  schema: demoSeedSchema,
  permission: "admin.demo.manage",
  rateLimit: { limit: 5, windowSec: 600 },
  successMessage: "Seeding started. Progress shows on this page.",
  handler: async (_input, { actor }): Promise<{ batchId: string }> => {
    const batch = await prepareDemoSeed({ actorId: actor.id });
    await auditStart(actor, "demo.seed_started", batch, {});
    after(async () => {
      try {
        await seedDemoData({ batchId: batch.batchId, actorId: actor.id });
      } catch (error) {
        logger.error("demo.background_seed_failed", { batchId: batch.batchId, error });
      }
    });
    revalidatePath(DEMO_DATA_PATH);
    return { batchId: batch.batchId };
  },
});

export const generateDemoDataAction = createAction({
  name: "demo.generate",
  schema: demoGenerateSchema,
  permission: "admin.demo.manage",
  rateLimit: { limit: 10, windowSec: 600 },
  successMessage: "Generating started. Progress shows on this page.",
  handler: async (input, { actor }): Promise<{ batchId: string }> => {
    const quantities = { jobs: input.jobs, freelancers: input.freelancers, clients: input.clients };
    const batch = await prepareDemoGenerate({ ...quantities, actorId: actor.id });
    await auditStart(actor, "demo.generate_started", batch, { quantities });
    after(async () => {
      try {
        await generateAdditionalDemoData({ batchId: batch.batchId, actorId: actor.id });
      } catch (error) {
        logger.error("demo.background_generate_failed", { batchId: batch.batchId, error });
      }
    });
    revalidatePath(DEMO_DATA_PATH);
    return { batchId: batch.batchId };
  },
});

export const verifyDemoDataAction = createAction({
  name: "demo.verify",
  schema: demoVerifySchema,
  permission: "admin.demo.manage",
  rateLimit: { limit: 20, windowSec: 600 },
  handler: async (_input, { actor }): Promise<IntegrityReport> => {
    const report = await verifyDemoData();
    await recordAudit({
      actor,
      action: "demo.verify",
      targetType: "demo_data",
      metadata: { ok: report.ok, failed: report.checks.filter((check) => !check.passed).map((check) => check.name), durationMs: report.durationMs },
    });
    return report;
  },
});

export const resetDemoDataAction = createAction({
  name: "demo.reset",
  schema: demoResetSchema,
  permission: "admin.demo.manage",
  rateLimit: { limit: 5, windowSec: 600 },
  successMessage: (report: ResetReport) => `Demo data reset. ${pluralize(report.total, "record")} removed.`,
  handler: async (_input, { actor }): Promise<ResetReport> => {
    // The service records the "demo.reset" audit entry with the counts.
    const report = await resetDemoData({ confirm: true, actorId: actor.id });
    // Demo records appear across the site (listings, profiles, dashboards).
    revalidatePath("/", "layout");
    return report;
  },
});

function errorCode(error: unknown): string | null {
  if (!isAPIError(error)) return null;
  const code = error.body?.code;
  return typeof code === "string" ? code : null;
}

export const signInAsShowcaseAction = createPublicAction({
  name: "demo.showcase_sign_in",
  schema: showcaseSignInSchema,
  rateLimit: { limit: 10, windowSec: 300 },
  handler: async (input): Promise<{ redirectTo: Route }> => {
    const availability = await showcaseAvailability();
    const password = showcasePassword();
    if (!availability.featureEnabled) throw new ForbiddenError("Sample account sign-in is turned off.");
    if (!availability.passwordConfigured || !password) throw new ForbiddenError("Sample account sign-in is not set up on this server.");
    const account = availability.accounts.find((entry) => entry.account === input.account);
    if (!account?.exists) throw new ForbiddenError("This sample account is not available right now.");
    await assertRateLimit(`demo.showcase_sign_in:account:${input.account}`, { limit: 120, windowSec: 600 });

    let userId: string;
    try {
      const result = await getAuth().api.signInEmail({
        body: { email: account.email, password, rememberMe: false },
        headers: new Headers(await headers()),
      });
      userId = result.user.id;
    } catch (error) {
      const code = errorCode(error);
      if (!code) throw error;
      await recordAuditBestEffort({
        actor: null,
        action: "demo.showcase_sign_in_failed",
        targetType: "user",
        metadata: { account: input.account, reason: code },
      });
      const blocked = signInBlockMessage(code);
      if (blocked) throw new ForbiddenError(blocked);
      logger.warn("demo.showcase_sign_in_rejected", { account: input.account, code });
      throw new UnauthenticatedError(SHOWCASE_SIGN_IN_FAILED);
    }

    const user = await loadViewerUser(userId);
    if (!user) throw new UnauthenticatedError(SHOWCASE_SIGN_IN_FAILED);
    const role = user.role ?? null;
    await recordAudit({
      actor: { id: userId, role },
      action: "demo.showcase_sign_in",
      targetType: "user",
      targetId: userId,
      targetUserId: userId,
      metadata: { account: input.account },
    });
    const membership = await getMembership({ id: userId, role, isDemo: Boolean(user.isDemo) });
    return { redirectTo: postAuthRedirect({ role, onboardingComplete: isOnboardingComplete(user), membership }) };
  },
});
