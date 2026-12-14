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
 */

const CHUNK_SIZE = 1000;

interface Writer {
  name: string;
  total: number;
  write: (from: number, to: number) => Promise<void>;
}

function writer<T>(name: string, model: Model<T>, documents: readonly Doc<T>[]): Writer {
  return {
    name,
    total: documents.length,
    write: async (from, to) => {
      await model.insertMany(documents.slice(from, to), { ordered: false, throwOnValidationError: true });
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

export async function writeDocuments(documents: DemoDocuments, onProgress: (progress: DemoProgress) => Promise<void>): Promise<void> {
  const all = writers(documents);
  const total = DEMO_DOCUMENT_ORDER.reduce((sum, name) => sum + all[name].total, 0);
  let completed = 0;
  for (const name of DEMO_DOCUMENT_ORDER) {
    const entry = all[name];
    for (let from = 0; from < entry.total; from += CHUNK_SIZE) {
      const to = Math.min(entry.total, from + CHUNK_SIZE);
      await entry.write(from, to);
      completed += to - from;
      await onProgress({ stage: `Writing ${collectionLabel(name).toLowerCase()}`, completed, total });
    }
  }
}
