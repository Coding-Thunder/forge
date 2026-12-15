// What: runs FORGE's scheduled maintenance once (membership expiry, renewal reminders 3 days before the end, reconciliation of unfinished Razorpay checkouts 10 minutes to 7 days old, CREATED checkouts older than 24 hours marked FAILED, job invitations past their expiry marked EXPIRED, genuine and sample counted apart, retry of undelivered queued emails), the same jobs as /api/cron/maintenance.
// Inputs: MONGODB_URI / MONGODB_DB_NAME and the email settings (env or .env.local); --allow-remote (operator only, production deployments).
// Outputs: one line per job count on stdout and a structured completion log; exit code 0 on success, 1 when a job failed, 2 when the target is refused.
import { connectDB, disconnectDB } from "@/server/db/connect";
import { waitForPendingEmails } from "@/server/email";
import { logger } from "@/server/logger";
import { runMaintenance } from "@/server/services/billing/maintenance";
import { guardScriptTarget } from "./lib/target";

async function main(): Promise<void> {
  guardScriptTarget("maintenance:run", { remoteAllowed: true });
  await connectDB();
  const report = await runMaintenance();
  await waitForPendingEmails();
  const lines = [
    `Memberships expired: ${report.expiredMemberships}`,
    `Renewal reminders sent: ${report.renewalReminders}`,
    `Checkouts reconciled with Razorpay: ${report.reconciledPayments}`,
    `Stale checkouts marked failed: ${report.staleCheckouts}`,
    `Job invitations expired: ${report.expiredInvitations}`,
    `Sample job invitations expired: ${report.expiredSampleInvitations}`,
    `Queued emails retried: ${report.emailsRetried}`,
    report.failed.length > 0 ? `Failed jobs: ${report.failed.join(", ")}` : "Failed jobs: none",
  ];
  process.stdout.write(`${lines.join("\n")}\n`);
  if (report.failed.length > 0) process.exitCode = 1;
}

main()
  .catch((error: unknown) => {
    logger.error("maintenance_run.failed", { error });
    process.exitCode = 1;
  })
  .finally(() => disconnectDB());
