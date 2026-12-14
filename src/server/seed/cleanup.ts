import "server-only";
import mongoose, { type Types } from "mongoose";
import { connectDB } from "@/server/db/connect";
import { logger } from "@/server/logger";
import { getStorageDriver } from "@/server/storage";
import { DEMO_COLLECTIONS } from "./collections";

/**
 * Removal of demo records. Only documents whose `isDemo` is strictly `true`
 * are deleted (optionally limited to some batches), together with what
 * belongs to them outside the demo-capable collections: Better Auth sessions
 * and accounts of demo users, uploaded files owned by demo users, and real
 * users' saved jobs and notifications that point at demo records.
 */

export interface RemovalReport {
  counts: Record<string, number>;
  realSavedJobsRemoved: number;
  realNotificationsRemoved: number;
  filesRemoved: number;
}

/** Records whose ids can appear in a real user's saved job or notification. */
const REFERENCED_COLLECTIONS = ["jobs", "proposals", "jobInvitations", "contracts", "milestones", "reviews", "conversations", "disputes", "reports"] as const;
const NOTIFICATION_ID_KEYS = ["jobId", "proposalId", "invitationId", "contractId", "milestoneId", "reviewId", "conversationId", "disputeId", "reportId"] as const;

function database(): mongoose.mongo.Db {
  const db = mongoose.connection.db;
  if (!db) throw new Error("demo cleanup: no database connection");
  return db;
}

function collectionOf(name: string): mongoose.Collection {
  const entry = DEMO_COLLECTIONS.find((candidate) => candidate.name === name);
  if (!entry) throw new Error(`demo cleanup: unknown collection ${name}`);
  return entry.model.collection;
}

async function idsOf(name: string, filter: Record<string, unknown>): Promise<Types.ObjectId[]> {
  const rows = await collectionOf(name).find(filter, { projection: { _id: 1 } }).toArray();
  return rows.map((row) => row._id as Types.ObjectId);
}

/** Deletes demo records (all of them, or those of the given batches). */
export async function removeDemoDocuments(options: { batchIds?: readonly string[] } = {}): Promise<RemovalReport> {
  await connectDB();
  const db = database();
  const filter: Record<string, unknown> = { isDemo: true };
  if (options.batchIds) filter.demoBatchId = { $in: [...options.batchIds] };

  const demoUserIds = await idsOf("users", filter);
  const referenced = new Map<string, Types.ObjectId[]>();
  for (const name of REFERENCED_COLLECTIONS) referenced.set(name, await idsOf(name, filter));

  const counts: Record<string, number> = {};
  const report: RemovalReport = { counts, realSavedJobsRemoved: 0, realNotificationsRemoved: 0, filesRemoved: 0 };

  // Real users' references to demo records (never the real records themselves).
  const demoJobIds = referenced.get("jobs") ?? [];
  if (demoJobIds.length > 0) {
    const removed = await collectionOf("savedJobs").deleteMany({ isDemo: { $ne: true }, job: { $in: demoJobIds } });
    report.realSavedJobsRemoved = removed.deletedCount;
  }
  const referencedHex = [...referenced.values()].flat().map((id) => id.toHexString());
  if (referencedHex.length > 0) {
    const removed = await collectionOf("notifications").deleteMany({
      isDemo: { $ne: true },
      $or: NOTIFICATION_ID_KEYS.map((key) => ({ [`data.${key}`]: { $in: referencedHex } })),
    });
    report.realNotificationsRemoved = removed.deletedCount;
  }

  // Files owned by demo users, or labelled demo: the stored object first, then the record.
  const fileFilter = { $or: [filter, ...(demoUserIds.length > 0 ? [{ owner: { $in: demoUserIds } }] : [])] };
  const files = await collectionOf("files").find(fileFilter, { projection: { _id: 1, key: 1 } }).toArray();
  if (files.length > 0) {
    const driver = getStorageDriver();
    for (const file of files) {
      const key = typeof file.key === "string" ? file.key : null;
      if (!key) continue;
      try {
        await driver.remove(key);
      } catch (error) {
        logger.warn("demo.file_remove_failed", { fileId: String(file._id), error });
      }
    }
    const removed = await collectionOf("files").deleteMany({ _id: { $in: files.map((file) => file._id) } });
    report.filesRemoved = removed.deletedCount;
  }

  for (const entry of DEMO_COLLECTIONS) {
    if (entry.name === "files") {
      counts.files = report.filesRemoved;
      continue;
    }
    const removed = await entry.model.collection.deleteMany(filter);
    counts[entry.name] = removed.deletedCount;
  }

  if (demoUserIds.length > 0) {
    const userIds = [...demoUserIds, ...demoUserIds.map((id) => id.toHexString())];
    const sessions = await db.collection("sessions").deleteMany({ userId: { $in: userIds } });
    const accounts = await db.collection("accounts").deleteMany({ userId: { $in: userIds } });
    counts.sessions = sessions.deletedCount;
    counts.accounts = accounts.deletedCount;
  } else {
    counts.sessions = 0;
    counts.accounts = 0;
  }
  return report;
}
