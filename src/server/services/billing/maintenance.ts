import "server-only";
import { deliverStaleQueuedEmails } from "@/server/email";
import { logger } from "@/server/logger";
import { expireDueSubscriptions, failStaleCheckouts, sendRenewalReminders } from "./subscriptions";

/**
 * The scheduled maintenance run (docs/ARCHITECTURE.md §18, §21): membership
 * expiry, renewal reminders, stale checkout cleanup, and a retry of queued
 * emails that were never delivered. Shared by `/api/cron/maintenance` and
 * `pnpm maintenance:run`. Every job is idempotent; one failing job does not
 * stop the others (its name is listed in `failed`).
 */

export interface MaintenanceReport {
  expiredMemberships: number;
  renewalReminders: number;
  staleCheckouts: number;
  emailsRetried: number;
  failed: string[];
  startedAt: string;
  finishedAt: string;
}

async function step(name: string, failed: string[], run: () => Promise<number>): Promise<number> {
  try {
    return await run();
  } catch (error) {
    logger.error("maintenance.job_failed", { job: name, error });
    failed.push(name);
    return 0;
  }
}

export async function runMaintenance(now: Date = new Date()): Promise<MaintenanceReport> {
  const failed: string[] = [];
  const startedAt = new Date().toISOString();
  const expiredMemberships = await step("expireDueSubscriptions", failed, () => expireDueSubscriptions(now));
  const renewalReminders = await step("sendRenewalReminders", failed, () => sendRenewalReminders(now));
  const staleCheckouts = await step("failStaleCheckouts", failed, () => failStaleCheckouts(now));
  const emailsRetried = await step("deliverStaleQueuedEmails", failed, () => deliverStaleQueuedEmails());
  const report = {
    expiredMemberships,
    renewalReminders,
    staleCheckouts,
    emailsRetried,
    failed,
    startedAt,
    finishedAt: new Date().toISOString(),
  };
  logger.info("maintenance.completed", { ...report });
  return report;
}
