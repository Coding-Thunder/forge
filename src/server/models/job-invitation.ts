import "server-only";
import { Schema, type HydratedDocument, type Types } from "mongoose";
import { INVITATION_STATUSES, type InvitationStatus } from "@/lib/domain/enums";
import { LIMITS } from "@/lib/domain/limits";
import { demoFields, registerModel, type DemoAttrs, type TimestampAttrs } from "./_shared";
import { requiredRef } from "./_fields";

/**
 * jobInvitations (demo-capable): a client invites a freelancer to a job.
 * Owner: F4. One invitation per (job, freelancer). Expiry is applied lazily
 * (status EXPIRED once `expiresAt` has passed).
 *
 * Referential policy: kept with the job (soft-deleted jobs keep them).
 */

export interface JobInvitationAttrs extends DemoAttrs, TimestampAttrs {
  job: Types.ObjectId;
  client: Types.ObjectId;
  freelancer: Types.ObjectId;
  message?: string | null;
  status: InvitationStatus;
  respondedAt?: Date | null;
  expiresAt: Date;
}

export type JobInvitationDocument = HydratedDocument<JobInvitationAttrs>;

const jobInvitationSchema = new Schema<JobInvitationAttrs>(
  {
    job: requiredRef("Job"),
    client: requiredRef("User"),
    freelancer: requiredRef("User"),
    message: { type: String, default: null, trim: true, maxlength: LIMITS.invitation.messageMax },
    status: { type: String, enum: INVITATION_STATUSES, default: "PENDING" },
    respondedAt: { type: Date, default: null },
    expiresAt: { type: Date, required: true },
    ...demoFields,
  },
  { collection: "jobInvitations", timestamps: true },
);

jobInvitationSchema.index({ job: 1, freelancer: 1 }, { unique: true });
jobInvitationSchema.index({ freelancer: 1, status: 1, createdAt: -1 });
jobInvitationSchema.index({ client: 1, createdAt: -1 });
// The maintenance cron's sweep of pending invitations past their expiry.
jobInvitationSchema.index({ status: 1, expiresAt: 1 });

export const JobInvitationModel = registerModel<JobInvitationAttrs>("JobInvitation", jobInvitationSchema);
