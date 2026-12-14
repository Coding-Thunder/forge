import { z } from "zod";
import { LIMITS } from "@/lib/domain/limits";
import { objectIdSchema, optionalTrimmedString } from "@/lib/validation/common";

/** Job invitation schemas (F4). */

export const INVITATION_MESSAGE_MAX = LIMITS.invitation.messageMax;
/** Days an invitation stays open before it reads as EXPIRED. */
export const INVITATION_TTL_DAYS = 14;
/** Invitations a client may send per day (all jobs together). */
export const INVITATIONS_PER_DAY = 30;

export const sendInvitationSchema = z.object({
  jobId: objectIdSchema,
  freelancerId: objectIdSchema,
  message: optionalTrimmedString(INVITATION_MESSAGE_MAX),
});

export const INVITATION_RESPONSES = ["ACCEPT", "DECLINE"] as const;
export type InvitationResponse = (typeof INVITATION_RESPONSES)[number];

export const respondToInvitationSchema = z.object({
  invitationId: objectIdSchema,
  response: z.enum(INVITATION_RESPONSES),
});

export type SendInvitationInput = z.output<typeof sendInvitationSchema>;
export type RespondToInvitationInput = z.output<typeof respondToInvitationSchema>;

/** Tabs of /dashboard/invitations (`?tab=`). */
export const INVITATION_TABS = ["pending", "responded", "expired"] as const;
export type InvitationTab = (typeof INVITATION_TABS)[number];
export const INVITATION_TAB_LABELS: Record<InvitationTab, string> = {
  pending: "Pending",
  responded: "Responded",
  expired: "Expired",
};

export function isInvitationTab(value: unknown): value is InvitationTab {
  return typeof value === "string" && (INVITATION_TABS as readonly string[]).includes(value);
}
