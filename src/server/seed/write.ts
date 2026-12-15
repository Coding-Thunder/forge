import "server-only";
import type { Model } from "mongoose";
import { ClientProfileModel } from "@/server/models/client-profile";
import { ContractModel } from "@/server/models/contract";
import { ConversationModel } from "@/server/models/conversation";
import { FreelancerProfileModel } from "@/server/models/freelancer-profile";
import { JobModel } from "@/server/models/job";
import { JobInvitationModel } from "@/server/models/job-invitation";
import { MessageModel } from "@/server/models/message";
import { MilestoneModel } from "@/server/models/milestone";
import { NotificationModel } from "@/server/models/notification";
import { PortfolioProjectModel } from "@/server/models/portfolio-project";
import { ProposalModel } from "@/server/models/proposal";
import { ReviewModel } from "@/server/models/review";
import { SavedJobModel } from "@/server/models/saved-job";
import { SubscriptionModel } from "@/server/models/subscription";
import { TransactionModel } from "@/server/models/transaction";
import { UserModel } from "@/server/models/user";
import { DEMO_DOCUMENT_ORDER, type DemoDocuments, type Doc } from "./build/documents";
import { collectionLabel } from "./collections";
import type { DemoProgress } from "./types";

/**
 * Writes a built batch: `insertMany` in chunks (unordered, validated by the
 * models), collections in dependency order, reporting progress per chunk.
 * Insert only: nothing is ever updated or deleted here.
 */

const CHUNK_SIZE = 1000;

/** The model of every collection a batch writes (the production seed checks their indexes and the ids already stored). */
export const DOCUMENT_MODELS = {
  users: UserModel,
  freelancerProfiles: FreelancerProfileModel,
  clientProfiles: ClientProfileModel,
  portfolioProjects: PortfolioProjectModel,
  subscriptions: SubscriptionModel,
  transactions: TransactionModel,
  jobs: JobModel,
  jobInvitations: JobInvitationModel,
  proposals: ProposalModel,
  savedJobs: SavedJobModel,
  contracts: ContractModel,
  milestones: MilestoneModel,
  reviews: ReviewModel,
  conversations: ConversationModel,
  messages: MessageModel,
  notifications: NotificationModel,
} as const satisfies Record<(typeof DEMO_DOCUMENT_ORDER)[number], unknown>;

export interface WriteOptions {
  /**
   * Resume a batch (the production seed): insert only the documents whose
   * `_id` is not stored yet and count the others as skipped. A duplicate on
   * any other unique index (email, username, slug, ...) still fails the
   * write: that is a collision with a record outside the batch.
   */
  skipExisting?: boolean;
}

/** Documents per collection: inserted by this write, or found stored already (skipped). */
export interface WriteReport {
  inserted: Record<string, number>;
  skipped: Record<string, number>;
}

interface Writer {
  name: string;
  total: number;
  /** Stores documents [from, to) and returns how many of them were stored already. */
  write: (from: number, to: number, skipExisting: boolean) => Promise<number>;
}

function isIdDuplicate(writeError: unknown): boolean {
  if (typeof writeError !== "object" || writeError === null) return false;
  const { code, errmsg } = writeError as { code?: unknown; errmsg?: unknown };
  return code === 11000 && typeof errmsg === "string" && /index: _id_ /.test(errmsg);
}

/** How many documents a failed unordered insert found stored already, or null when anything else went wrong. */
function alreadyStored(error: unknown): number | null {
  if (typeof error !== "object" || error === null || !("writeErrors" in error)) return null;
  const raw: unknown = error.writeErrors;
  const writeErrors: unknown[] = Array.isArray(raw) ? raw : raw ? [raw] : [];
  return writeErrors.length > 0 && writeErrors.every(isIdDuplicate) ? writeErrors.length : null;
}

function writer<T>(name: string, model: Model<T>, documents: readonly Doc<T>[]): Writer {
  return {
    name,
    total: documents.length,
    write: async (from, to, skipExisting) => {
      const slice = documents.slice(from, to);
      if (!skipExisting) {
        await model.insertMany(slice, { ordered: false, throwOnValidationError: true });
        return 0;
      }
      const rows = await model.collection.find({ _id: { $in: slice.map((document) => document._id) } }, { projection: { _id: 1 } }).toArray();
      const stored = new Set(rows.map((row) => String(row._id)));
      const missing = slice.filter((document) => !stored.has(document._id.toHexString()));
      if (missing.length === 0) return slice.length;
      try {
        await model.insertMany(missing, { ordered: false, throwOnValidationError: true });
        return slice.length - missing.length;
      } catch (error) {
        // Stored in the meantime (by the run this one took over from): the same documents, so they count as skipped.
        const duplicates = alreadyStored(error);
        if (duplicates === null) throw error;
        return slice.length - missing.length + duplicates;
      }
    },
  };
}

function writers(documents: DemoDocuments): Record<(typeof DEMO_DOCUMENT_ORDER)[number], Writer> {
  return {
    users: writer("users", UserModel, documents.users),
    freelancerProfiles: writer("freelancerProfiles", FreelancerProfileModel, documents.freelancerProfiles),
    clientProfiles: writer("clientProfiles", ClientProfileModel, documents.clientProfiles),
    portfolioProjects: writer("portfolioProjects", PortfolioProjectModel, documents.portfolioProjects),
    subscriptions: writer("subscriptions", SubscriptionModel, documents.subscriptions),
    transactions: writer("transactions", TransactionModel, documents.transactions),
    jobs: writer("jobs", JobModel, documents.jobs),
    jobInvitations: writer("jobInvitations", JobInvitationModel, documents.jobInvitations),
    proposals: writer("proposals", ProposalModel, documents.proposals),
    savedJobs: writer("savedJobs", SavedJobModel, documents.savedJobs),
    contracts: writer("contracts", ContractModel, documents.contracts),
    milestones: writer("milestones", MilestoneModel, documents.milestones),
    reviews: writer("reviews", ReviewModel, documents.reviews),
    conversations: writer("conversations", ConversationModel, documents.conversations),
    messages: writer("messages", MessageModel, documents.messages),
    notifications: writer("notifications", NotificationModel, documents.notifications),
  };
}

export async function writeDocuments(
  documents: DemoDocuments,
  onProgress: (progress: DemoProgress) => Promise<void>,
  options: WriteOptions = {},
): Promise<WriteReport> {
  const all = writers(documents);
  const total = DEMO_DOCUMENT_ORDER.reduce((sum, name) => sum + all[name].total, 0);
  const report: WriteReport = { inserted: {}, skipped: {} };
  let completed = 0;
  for (const name of DEMO_DOCUMENT_ORDER) {
    const entry = all[name];
    report.inserted[name] = 0;
    report.skipped[name] = 0;
    for (let from = 0; from < entry.total; from += CHUNK_SIZE) {
      const to = Math.min(entry.total, from + CHUNK_SIZE);
      const skipped = await entry.write(from, to, options.skipExisting === true);
      report.inserted[name] += to - from - skipped;
      report.skipped[name] += skipped;
      completed += to - from;
      await onProgress({ stage: `Writing ${collectionLabel(name).toLowerCase()}`, completed, total });
    }
  }
  return report;
}
