import "server-only";
import type { Types } from "mongoose";
import { connectDB } from "@/server/db/connect";
import { JobInvitationModel, type JobInvitationAttrs } from "@/server/models/job-invitation";

/**
 * Lazy invitation expiry (F4): a PENDING invitation past `expiresAt` reads as
 * EXPIRED everywhere. It is written as EXPIRED by the mutations that touch it
 * (answering it, applying to its job) and by `expireDueInvitations()`, which
 * the hourly maintenance cron calls for every invitation; page reads never
 * write it.
 */

export function isInvitationExpired(invitation: Pick<JobInvitationAttrs, "status" | "expiresAt">, now: Date = new Date()): boolean {
  return invitation.status === "EXPIRED" || (invitation.status === "PENDING" && invitation.expiresAt.getTime() <= now.getTime());
}

/**
 * Writes EXPIRED on pending invitations past their expiry: of one freelancer
 * or client, or every invitation when no filter is given (the maintenance
 * cron). Returns how many changed.
 */
export async function expireDueInvitations(
  filter: { freelancer?: Types.ObjectId; client?: Types.ObjectId } = {},
  now: Date = new Date(),
): Promise<number> {
  await connectDB();
  const result = await JobInvitationModel.updateMany(
    { ...filter, status: "PENDING", expiresAt: { $lte: now } },
    { $set: { status: "EXPIRED" } },
  );
  return result.modifiedCount;
}
