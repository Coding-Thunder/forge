"use server";

import { revalidatePath } from "next/cache";
import type { InvitationStatus } from "@/lib/domain/enums";
import { respondToInvitationSchema, sendInvitationSchema } from "@/lib/validation/invitations";
import { respondToInvitation, sendInvitation } from "@/server/services/invitations/service";
import { createAction } from "./_lib/action";

/**
 * Job invitation actions (F4). Membership and a verified email are required;
 * the daily invitation quota, job ownership and the freelancer's
 * availability are checked by `services/invitations/service.ts`.
 */

export const sendInvitationAction = createAction({
  name: "invitations.send",
  schema: sendInvitationSchema,
  roles: ["CLIENT"],
  permission: "invitation.send",
  requireVerifiedEmail: true,
  successMessage: "Invitation sent.",
  handler: async (input, { actor }): Promise<{ invitationId: string; conversationId: string | null }> => {
    const result = await sendInvitation(actor, input);
    revalidatePath(`/client/jobs/${input.jobId}`);
    revalidatePath("/client/messages");
    return result;
  },
});

export const respondToInvitationAction = createAction({
  name: "invitations.respond",
  schema: respondToInvitationSchema,
  roles: ["FREELANCER"],
  permission: "invitation.respond",
  requireVerifiedEmail: true,
  successMessage: (data: { status: InvitationStatus }) =>
    data.status === "DECLINED" ? "Invitation declined. The client has been told." : undefined,
  handler: async (input, { actor }): Promise<{ invitationId: string; status: InvitationStatus; applyHref: string | null }> => {
    const result = await respondToInvitation(actor, input.invitationId, input.response);
    revalidatePath("/dashboard/invitations");
    revalidatePath("/dashboard");
    return result;
  },
});
