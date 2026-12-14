import "server-only";
import { connectDB } from "@/server/db/connect";
import { ConflictError, ValidationError } from "@/server/errors";
import { logger } from "@/server/logger";
import { DemoMetadataModel } from "@/server/models/demo-metadata";
import { BUSY_MESSAGE, settleRunningBatches } from "./batches";
import { removeDemoDocuments } from "./cleanup";
import { auditDemoOperation, invalidateDemoDependentCaches } from "./context";
import type { ResetReport } from "./types";

/**
 * Removes every demo record (call through `resetDemoData`, which runs the
 * production-data guard first). Real records are never touched, apart from
 * real users' saved jobs and notifications that point at demo records.
 * Batch records stay as history with status RESET.
 */

export async function runReset(options: { confirm: true; actorId?: string }): Promise<ResetReport> {
  if (options.confirm !== true) {
    throw new ValidationError("Confirm the reset to delete the demo data.", { confirm: ["Confirm that every demo record should be deleted."] });
  }
  const started = Date.now();
  await connectDB();
  if (await settleRunningBatches()) throw new ConflictError(BUSY_MESSAGE);
  const removal = await removeDemoDocuments();
  const resetAt = new Date();
  const batches = await DemoMetadataModel.updateMany({ status: "COMPLETE" }, { $set: { status: "RESET", resetAt, lock: null, progress: null } });
  const report: ResetReport = {
    counts: removal.counts,
    total: Object.values(removal.counts).reduce((sum, count) => sum + count, 0),
    realSavedJobsRemoved: removal.realSavedJobsRemoved,
    realNotificationsRemoved: removal.realNotificationsRemoved,
    filesRemoved: removal.filesRemoved,
    batchesReset: batches.modifiedCount,
    durationMs: Date.now() - started,
  };
  await auditDemoOperation(options.actorId, "demo.reset", undefined, {
    total: report.total,
    counts: report.counts,
    realSavedJobsRemoved: report.realSavedJobsRemoved,
    realNotificationsRemoved: report.realNotificationsRemoved,
    batchesReset: report.batchesReset,
  });
  invalidateDemoDependentCaches();
  logger.info("demo.reset_completed", { total: report.total, batchesReset: report.batchesReset, durationMs: report.durationMs });
  return report;
}
