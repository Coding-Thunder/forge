import "server-only";
import { recordAudit, type AuditActor } from "@/server/audit";
import { connectDB } from "@/server/db/connect";
import { isObjectIdString } from "@/server/db/dto";
import { ValidationError } from "@/server/errors";
import { logger } from "@/server/logger";
import { ClientProfileModel } from "@/server/models/client-profile";
import { JobModel } from "@/server/models/job";
import { UserModel } from "@/server/models/user";
import { invalidateAnalyticsCache } from "@/server/services/analytics/shared";
import { invalidatePublicStatsCache } from "@/server/services/public/job-stats";
import { invalidateDemoDataPresence } from "@/server/services/settings/demo";
import { reportProgress } from "./batches";
import type { TakenIdentifiers } from "./build/people";
import type { DemoProgress } from "./types";

/** Shared steps of the demo seed, generate and reset services. */

/**
 * Emails, usernames, company names and job slugs already in use (demo or
 * real). `excludeBatchId` leaves out that batch's own records, so a resumed
 * production seed builds the same world as its first attempt (production.ts).
 */
export async function loadTakenIdentifiers(options: { excludeBatchId?: string } = {}): Promise<{ taken: TakenIdentifiers; takenSlugs: Set<string> }> {
  await connectDB();
  const others = options.excludeBatchId ? { demoBatchId: { $ne: options.excludeBatchId } } : {};
  const [users, companies, jobs] = await Promise.all([
    UserModel.collection.find(others, { projection: { email: 1, username: 1 } }).toArray(),
    ClientProfileModel.collection.find({ companyName: { $nin: ["", null] }, ...others }, { projection: { companyName: 1 } }).toArray(),
    JobModel.collection.find(others, { projection: { slug: 1 } }).toArray(),
  ]);
  const strings = (values: unknown[]) => values.filter((value): value is string => typeof value === "string" && value.length > 0);
  return {
    taken: {
      emails: new Set(strings(users.map((user) => user.email))),
      usernames: new Set(strings(users.map((user) => user.username))),
      companyNames: new Set(strings(companies.map((company) => company.companyName))),
    },
    takenSlugs: new Set(strings(jobs.map((job) => job.slug))),
  };
}

/** The anchor every timestamp is relative to: the given date (not in the future) or now. */
export function resolveAnchor(anchorDate: Date | undefined, now = new Date()): Date {
  if (!anchorDate) return now;
  if (Number.isNaN(anchorDate.getTime())) throw new ValidationError("The anchor date is not a valid date.", { anchorDate: ["Enter a valid date."] });
  if (anchorDate.getTime() > now.getTime() + 60_000) {
    throw new ValidationError("The anchor date cannot be in the future.", { anchorDate: ["Choose a date that is not in the future."] });
  }
  return anchorDate;
}

/** Progress goes to the caller and to the batch record (which also serves as the heartbeat). */
export function progressReporter(batchId: string, onProgress?: (progress: DemoProgress) => void): (progress: DemoProgress) => Promise<void> {
  return async (progress) => {
    onProgress?.(progress);
    await reportProgress(batchId, progress);
  };
}

/** The admin who started a batch (role from the database), or the system for scripts. */
export async function auditActorFor(actorId: string | undefined): Promise<AuditActor> {
  if (!actorId || !isObjectIdString(actorId)) return null;
  await connectDB();
  const user = await UserModel.findById(actorId).select({ role: 1 }).lean();
  return { id: actorId, role: user?.role ?? null };
}

/**
 * Demo data changed: drop this process's cached analytics (F8) and public
 * aggregations (F1), so the admin pages and category counts show it at once.
 */
export function invalidateDemoDependentCaches(): void {
  invalidateAnalyticsCache();
  invalidatePublicStatsCache();
  invalidateDemoDataPresence();
}

/** Audit entries of demo operations must not undo finished work, so a failed write is logged. */
export async function auditDemoOperation(actorId: string | undefined, action: string, targetId: string | undefined, metadata: Record<string, unknown>): Promise<void> {
  try {
    await recordAudit({ actor: await auditActorFor(actorId), action, targetType: "demo_data", targetId, metadata });
  } catch (error) {
    logger.error("demo.audit_failed", { action, error });
  }
}
