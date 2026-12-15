import "server-only";
import { deliverStaleQueuedEmails } from "@/server/email";
import { logger } from "@/server/logger";
import { expireDueInvitations } from "@/server/services/invitations/expiry";
import { reconcilePendingPayments } from "@/server/services/payments/reconciliation";
import { expireDueSubscriptions, failStaleCheckouts, sendRenewalReminders } from "./subscriptions";

/**
 * The scheduled maintenance run (docs/ARCHITECTURE.md §18, §21): membership
 * expiry, renewal reminders, payment reconciliation with Razorpay (before the
 * stale checkout cleanup, so a payment that did arrive is fulfilled rather
 * than expired), stale checkout cleanup, job invitation expiry, and a retry
 * of queued emails that were never delivered. Shared by
 * `/api/cron/maintenance` and `pnpm maintenance:run`. Every job is
 * idempotent; one failing job does not stop the others (its name is listed in
 * `failed`). The membership, payment and invitation counts are of genuine
 * records (§17); sample invitations, which expire like any other, are
 * reported apart.
 */

export interface MaintenanceReport {
  expiredMemberships: number;
  renewalReminders: number;
  reconciledPayments: number;
  staleCheckouts: number;
  /** Genuine job invitations marked EXPIRED. */
  expiredInvitations: number;
  /** Sample job invitations marked EXPIRED (never added to `expiredInvitations`). */
  expiredSampleInvitations: number;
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
  const reconciledPayments = await step("reconcilePendingPayments", failed, () => reconcilePendingPayments(now));
  const staleCheckouts = await step("failStaleCheckouts", failed, () => failStaleCheckouts(now));
  const expiredInvitations = await step("expireDueInvitations", failed, () => expireDueInvitations({ isDemo: false }, now));
  const expiredSampleInvitations = await step("expireDueSampleInvitations", failed, () => expireDueInvitations({ isDemo: true }, now));
  const emailsRetried = await step("deliverStaleQueuedEmails", failed, () => deliverStaleQueuedEmails());
  const report = {
    expiredMemberships,
    renewalReminders,
    reconciledPayments,
    staleCheckouts,
    expiredInvitations,
    expiredSampleInvitations,
    emailsRetried,
    failed,
    startedAt,
    finishedAt: new Date().toISOString(),
  };
  logger.info("maintenance.completed", { ...report });
  return report;
}
