import "server-only";
import { AnnouncementModel } from "@/server/models/announcement";
import { AuditLogModel } from "@/server/models/audit-log";
import { CategoryModel } from "@/server/models/category";
import { ClientProfileModel } from "@/server/models/client-profile";
import { ContactMessageModel } from "@/server/models/contact-message";
import { ContractModel } from "@/server/models/contract";
import { ConversationModel } from "@/server/models/conversation";
import { CounterModel } from "@/server/models/counter";
import { DemoMetadataModel } from "@/server/models/demo-metadata";
import { DisputeModel } from "@/server/models/dispute";
import { EmailOutboxModel } from "@/server/models/email-outbox";
import { FileModel } from "@/server/models/file";
import { FreelancerProfileModel } from "@/server/models/freelancer-profile";
import { InvoiceModel } from "@/server/models/invoice";
import { JobModel } from "@/server/models/job";
import { JobInvitationModel } from "@/server/models/job-invitation";
import { MessageModel } from "@/server/models/message";
import { MilestoneModel } from "@/server/models/milestone";
import { NotificationModel } from "@/server/models/notification";
import { PlatformSettingsModel } from "@/server/models/platform-settings";
import { PortfolioProjectModel } from "@/server/models/portfolio-project";
import { ProposalModel } from "@/server/models/proposal";
import { RateLimitBucketModel } from "@/server/models/rate-limit-bucket";
import { ReportModel } from "@/server/models/report";
import { ReviewModel } from "@/server/models/review";
import { SavedJobModel } from "@/server/models/saved-job";
import { SkillModel } from "@/server/models/skill";
import { SubscriptionModel } from "@/server/models/subscription";
import { SupportSessionModel } from "@/server/models/support-session";
import { TransactionModel } from "@/server/models/transaction";
import { UserModel } from "@/server/models/user";
import { WebhookEventModel } from "@/server/models/webhook-event";
import { WithdrawalModel } from "@/server/models/withdrawal";

/**
 * Every application model (docs/ARCHITECTURE.md §8). Importing this module
 * registers them all with Mongoose, so `populate()` across domains and
 * `scripts/db-init.ts` (index sync) see the complete set.
 *
 * Better Auth's own collections (sessions, accounts, verifications) are
 * managed by its adapter and are not Mongoose models.
 *
 * When you add a model file, add it here; `tests/integration/models/registry.test.ts`
 * fails when a file in src/server/models is missing from this list.
 */
export const ALL_MODELS = [
  UserModel,
  AuditLogModel,
  NotificationModel,
  SupportSessionModel,
  RateLimitBucketModel,
  FileModel,
  EmailOutboxModel,
  CategoryModel,
  SkillModel,
  FreelancerProfileModel,
  ClientProfileModel,
  PortfolioProjectModel,
  JobModel,
  ProposalModel,
  JobInvitationModel,
  SavedJobModel,
  ContractModel,
  MilestoneModel,
  ReviewModel,
  DisputeModel,
  ReportModel,
  ConversationModel,
  MessageModel,
  TransactionModel,
  SubscriptionModel,
  InvoiceModel,
  WithdrawalModel,
  WebhookEventModel,
  PlatformSettingsModel,
  AnnouncementModel,
  DemoMetadataModel,
  CounterModel,
  ContactMessageModel,
] as const;

/** Any one of the registered models. */
export type RegisteredModel = (typeof ALL_MODELS)[number];
