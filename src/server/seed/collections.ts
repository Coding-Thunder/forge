import "server-only";
import type mongoose from "mongoose";
import { ClientProfileModel } from "@/server/models/client-profile";
import { ContractModel } from "@/server/models/contract";
import { ConversationModel } from "@/server/models/conversation";
import { DisputeModel } from "@/server/models/dispute";
import { FileModel } from "@/server/models/file";
import { FreelancerProfileModel } from "@/server/models/freelancer-profile";
import { InvoiceModel } from "@/server/models/invoice";
import { JobModel } from "@/server/models/job";
import { JobInvitationModel } from "@/server/models/job-invitation";
import { MessageModel } from "@/server/models/message";
import { MilestoneModel } from "@/server/models/milestone";
import { NotificationModel } from "@/server/models/notification";
import { PortfolioProjectModel } from "@/server/models/portfolio-project";
import { ProposalModel } from "@/server/models/proposal";
import { ReportModel } from "@/server/models/report";
import { ReviewModel } from "@/server/models/review";
import { SavedJobModel } from "@/server/models/saved-job";
import { SubscriptionModel } from "@/server/models/subscription";
import { TransactionModel } from "@/server/models/transaction";
import { UserModel } from "@/server/models/user";
import { WithdrawalModel } from "@/server/models/withdrawal";

/**
 * Every collection that can hold demo records (`isDemo` + `demoBatchId`),
 * in the order a reset deletes them (dependent records first, users last).
 * Better Auth's sessions and accounts are handled separately.
 */

export interface DemoCollection {
  name: string;
  label: string;
  model: { collection: mongoose.Collection };
}

export const DEMO_COLLECTIONS: readonly DemoCollection[] = [
  { name: "notifications", label: "Notifications", model: NotificationModel },
  { name: "messages", label: "Messages", model: MessageModel },
  { name: "conversations", label: "Conversations", model: ConversationModel },
  { name: "reviews", label: "Reviews", model: ReviewModel },
  { name: "disputes", label: "Disputes", model: DisputeModel },
  { name: "reports", label: "Reports", model: ReportModel },
  { name: "milestones", label: "Milestones", model: MilestoneModel },
  { name: "contracts", label: "Contracts", model: ContractModel },
  { name: "savedJobs", label: "Saved jobs", model: SavedJobModel },
  { name: "proposals", label: "Proposals", model: ProposalModel },
  { name: "jobInvitations", label: "Job invitations", model: JobInvitationModel },
  { name: "jobs", label: "Jobs", model: JobModel },
  { name: "invoices", label: "Invoices", model: InvoiceModel },
  { name: "withdrawals", label: "Withdrawals", model: WithdrawalModel },
  { name: "transactions", label: "Payment records", model: TransactionModel },
  { name: "subscriptions", label: "Memberships", model: SubscriptionModel },
  { name: "portfolioProjects", label: "Portfolio projects", model: PortfolioProjectModel },
  { name: "files", label: "Files", model: FileModel },
  { name: "clientProfiles", label: "Client profiles", model: ClientProfileModel },
  { name: "freelancerProfiles", label: "Freelancer profiles", model: FreelancerProfileModel },
  { name: "users", label: "Accounts", model: UserModel },
];

/** Display order for counts (people first, activity last). */
export const DEMO_COLLECTION_DISPLAY_ORDER: readonly string[] = [
  "users",
  "freelancerProfiles",
  "clientProfiles",
  "portfolioProjects",
  "jobs",
  "proposals",
  "jobInvitations",
  "savedJobs",
  "contracts",
  "milestones",
  "reviews",
  "conversations",
  "messages",
  "notifications",
  "subscriptions",
  "transactions",
  "disputes",
  "reports",
  "invoices",
  "withdrawals",
  "files",
];

export function collectionLabel(name: string): string {
  return DEMO_COLLECTIONS.find((entry) => entry.name === name)?.label ?? name;
}

/** Demo documents per collection right now. */
export async function countDemoDocuments(): Promise<Record<string, number>> {
  const entries = await Promise.all(
    DEMO_COLLECTIONS.map(async (entry) => [entry.name, await entry.model.collection.countDocuments({ isDemo: true })] as const),
  );
  return Object.fromEntries(entries);
}
