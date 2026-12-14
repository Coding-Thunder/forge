"use server";

import type { Route } from "next";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { after } from "next/server";
import { isAPIError } from "better-auth/api";
import {
  demoGenerateSchema,
  demoResetSchema,
  demoSeedSchema,
  demoVerifySchema,
  showcaseRepairSchema,
  showcaseSignInSchema,
  showcaseSignOutSchema,
} from "@/lib/validation/demo";
import { pluralize } from "@/lib/format";
import { recordAudit, recordAuditBestEffort } from "@/server/audit";
import { getAuth, signInBlockMessage } from "@/server/auth/auth";
import { postAuthRedirect } from "@/server/auth/redirects";
import { isOnboardingComplete, loadViewerUser } from "@/server/auth/session-user";
import { deleteShowcaseSessions } from "@/server/auth/showcase-sessions";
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
  repairShowcaseCredentials,
  resetDemoData,
  seedDemoData,
  showcaseAvailability,
  showcasePassword,
  verifyDemoData,
  type IntegrityReport,
  type ResetReport,
  type ShowcaseAccount,
  type ShowcaseRepairReport,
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
 * labelled showcase accounts while `features.showcaseLogins` is on. The
 * password (derived on the server, or DEMO_SHOWCASE_PASSWORD) never leaves the
 * server; when it no longer matches the stored credential the action repairs
 * the credential and tries once more.
 *
 * Sample accounts on the admin page (SUPER_ADMIN, `admin.settings.manage`,
 * like the "Showcase sign-ins" setting): repair their credentials, or sign
 * them out everywhere. Both are audited.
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

/** Better Auth's answer when the password does not match the stored credential. */
const CREDENTIAL_MISMATCH = "INVALID_EMAIL_OR_PASSWORD";

async function showcaseSignIn(account: ShowcaseAccount, email: string, requestHeaders: Headers): Promise<string> {
  const result = await (await getAuth()).api.signInEmail({
    body: { email, password: showcasePassword(account), rememberMe: false },
    headers: requestHeaders,
  });
  return result.user.id;
}

export const repairShowcaseAccountsAction = createAction({
  name: "demo.showcase_repair",
  schema: showcaseRepairSchema,
  permission: "admin.settings.manage",
  rateLimit: { limit: 10, windowSec: 600 },
  successMessage: (report: ShowcaseRepairReport) =>
    report.repaired.length > 0
      ? `Sample sign-in repaired for ${pluralize(report.repaired.length, "account")}.`
      : report.unchanged.length > 0
        ? "Sample sign-in already works. Nothing needed repairing."
        : "There are no sample accounts to repair. Seed demo data to create them.",
  handler: async (_input, { actor }): Promise<ShowcaseRepairReport> => {
    const report = await repairShowcaseCredentials();
    await recordAudit({ actor, action: "demo.showcase_repaired", targetType: "demo_data", targetId: "showcase", metadata: { ...report, reason: "admin" } });
    revalidatePath(DEMO_DATA_PATH);
    return report;
  },
});

export const signOutShowcaseAccountsAction = createAction({
  name: "demo.showcase_sign_out",
  schema: showcaseSignOutSchema,
  permission: "admin.settings.manage",
  rateLimit: { limit: 10, windowSec: 600 },
  successMessage: (result: { sessions: number }) =>
    result.sessions > 0 ? `Sample accounts signed out. ${pluralize(result.sessions, "session")} ended.` : "No sample account was signed in.",
  handler: async (_input, { actor }): Promise<{ sessions: number }> => {
    const sessions = await deleteShowcaseSessions();
    await recordAudit({ actor, action: "demo.showcase_signed_out", targetType: "demo_data", targetId: "showcase", metadata: { sessions, reason: "admin" } });
    return { sessions };
  },
});

export const signInAsShowcaseAction = createPublicAction({
  name: "demo.showcase_sign_in",
  schema: showcaseSignInSchema,
  rateLimit: { limit: 10, windowSec: 300 },
  handler: async (input): Promise<{ redirectTo: Route }> => {
    const availability = await showcaseAvailability();
    if (!availability.featureEnabled) throw new ForbiddenError("Sample account sign-in is turned off.");
    const account = availability.accounts.find((entry) => entry.account === input.account);
    if (!account?.exists) throw new ForbiddenError("This sample account is not available right now.");
    await assertRateLimit(`demo.showcase_sign_in:account:${input.account}`, { limit: 120, windowSec: 600 });

    const requestHeaders = new Headers(await headers());
    let userId: string;
    try {
      try {
        userId = await showcaseSignIn(input.account, account.email, requestHeaders);
      } catch (error) {
        if (errorCode(error) !== CREDENTIAL_MISMATCH) throw error;
        // The sample password changed (BETTER_AUTH_SECRET or DEMO_SHOWCASE_PASSWORD) since the account was created: repair it once.
        const report = await repairShowcaseCredentials([input.account]);
        if (report.repaired.length === 0) throw error;
        await recordAuditBestEffort({
          actor: null,
          action: "demo.showcase_repaired",
          targetType: "demo_data",
          targetId: "showcase",
          metadata: { ...report, reason: "sign_in" },
        });
        userId = await showcaseSignIn(input.account, account.email, requestHeaders);
      }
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
