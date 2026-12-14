"use server";

import { revalidatePath } from "next/cache";
import { contactMessageIdSchema, handleReportSchema } from "@/lib/validation/admin";
import { createAction } from "@/server/actions/_lib/action";
import { handleReport, markContactMessageHandled } from "@/server/services/admin/reports";

/** Reports and contact messages (F8, admin.reports.manage). */

export const handleReportAction = createAction({
  name: "admin.handle_report",
  schema: handleReportSchema,
  permission: "admin.reports.manage",
  rateLimit: { limit: 120, windowSec: 600 },
  successMessage: (data: { status: string }) => (data.status === "ACTIONED" ? "Report marked as actioned." : "Report dismissed."),
  handler: async (input, { actor }) => {
    const result = await handleReport(actor, input);
    revalidatePath("/admin/reports");
    revalidatePath("/admin");
    return result;
  },
});

export const markContactHandledAction = createAction({
  name: "admin.mark_contact_handled",
  schema: contactMessageIdSchema,
  permission: "admin.reports.manage",
  rateLimit: { limit: 120, windowSec: 600 },
  successMessage: "Marked as handled.",
  handler: async (input, { actor }): Promise<{ handled: true }> => {
    await markContactMessageHandled(actor, input.messageId);
    revalidatePath("/admin/reports");
    return { handled: true };
  },
});
