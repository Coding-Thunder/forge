import "server-only";
import type { Types } from "mongoose";
import { connectDB } from "@/server/db/connect";
import { JobInvitationModel, type JobInvitationAttrs } from "@/server/models/job-invitation";

/**
 * Lazy invitation expiry (F4): a PENDING invitation past `expiresAt` reads as
 * EXPIRED everywhere. It is written as EXPIRED by the mutations that touch it
 * (answering it, applying to its job) and by `expireDueInvitations()`, which
 * the hourly maintenance cron calls for every invitation, genuine and sample
 * counted apart; page reads never write it.
 */

export function isInvitationExpired(invitation: Pick<JobInvitationAttrs, "status" | "expiresAt">, now: Date = new Date()): boolean {
  return invitation.status === "EXPIRED" || (invitation.status === "PENDING" && invitation.expiresAt.getTime() <= now.getTime());
}

/**
 * Writes EXPIRED on pending invitations past their expiry: of one freelancer
 * or client, or every invitation when no filter is given. `isDemo` limits it
 * to one realm (§17): true the sample invitations, false the genuine ones
 * (`isDemo` false or missing), so the maintenance cron reports the two
 * apart. Returns how many changed.
 */
export async function expireDueInvitations(
  filter: { freelancer?: Types.ObjectId; client?: Types.ObjectId; isDemo?: boolean } = {},
  now: Date = new Date(),
): Promise<number> {
  await connectDB();
  const { isDemo, ...people } = filter;
  const realm = isDemo === undefined ? {} : { isDemo: isDemo ? true : { $ne: true } };
  const result = await JobInvitationModel.updateMany(
    { ...people, ...realm, status: "PENDING", expiresAt: { $lte: now } },
    { $set: { status: "EXPIRED" } },
  );
  return result.modifiedCount;
}
