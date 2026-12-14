"use server";

import { createReportSchema } from "@/lib/validation/reports";
import { createReport } from "@/server/services/reports/service";
import { createAction } from "./_lib/action";

/**
 * Report actions (F5). Any member can report a user, job, proposal, message
 * or review (membership required, Payment Shield default); the service checks
 * the target, duplicates, self-reports and the daily limit. Reports are
 * handled by the moderation team (F8), so no member page changes here.
 */

export const createReportAction = createAction({
  name: "reports.create",
  schema: createReportSchema,
  permission: "report.create",
  requireVerifiedEmail: true,
  successMessage: "Report sent. Our team will review it.",
  handler: async (input, { actor }): Promise<{ reportId: string }> => createReport(actor, input),
});
