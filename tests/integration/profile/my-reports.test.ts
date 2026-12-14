import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { accountSettingsNav, MyReportsList } from "@/components/profile/account-sections";
import { createReportSchema } from "@/lib/validation/reports";
import { ReportModel } from "@/server/models/report";
import { createReport, listMyReports } from "@/server/services/reports/service";
import { actorFromUser, createAdminUser, createJob } from "../../factories";
import { setupTestDatabase } from "../../helpers/db";
import { clientMember, freelancerMember } from "../contracts/helpers";

/**
 * "Your reports" on /dashboard/settings and /client/settings: the member's
 * own reports with what was reported, the reason, the status and the dates,
 * and nobody's identity (not other reporters, not the moderator).
 */

setupTestDatabase();

function textOf(markup: string): string {
  return markup
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ");
}

function reportOf(targetType: "USER" | "JOB", targetId: string, reason: "SPAM" | "SCAM") {
  return createReportSchema.parse({ targetType, targetId, reason, details: "Asks for payment outside the platform." });
}

describe("Your reports", () => {
  it("lists the member's own reports with status and dates, and nobody's identity", async () => {
    const reporter = await freelancerMember({ fullName: "Ritika Menon" });
    const otherReporter = await freelancerMember({ fullName: "Dev Malhotra" });
    const reported = await clientMember({ fullName: "Harsh Vora" });
    const moderator = await createAdminUser({ fullName: "Neha Kulkarni" });
    const job = await createJob({ client: reported.user._id });

    await createReport(reporter.actor, reportOf("JOB", job._id.toHexString(), "SCAM"));
    await createReport(reporter.actor, reportOf("USER", reported.id, "SPAM"));
    await createReport(otherReporter.actor, reportOf("JOB", job._id.toHexString(), "SPAM"));
    await ReportModel.updateOne(
      { reporter: reporter.user._id, targetType: "JOB" },
      { $set: { status: "ACTIONED", handledBy: moderator._id, handledAt: new Date(), resolutionNote: "Removed the listing." } },
    );

    const reports = await listMyReports(reporter.actor, { page: 1, pageSize: 20 });
    expect(reports.total).toBe(2);
    const text = textOf(renderToString(MyReportsList({ reports })));
    expect(text).toContain("Job: Scam or fraud");
    expect(text).toContain("Action taken");
    expect(text).toContain("reviewed");
    expect(text).toContain("User: Spam");
    expect(text).toContain("Being reviewed");
    for (const name of ["Ritika Menon", "Dev Malhotra", "Harsh Vora", "Neha Kulkarni", "Removed the listing."]) {
      expect(text).not.toContain(name);
    }
  });

  it("says what to do when the member has reported nothing", async () => {
    const member = await clientMember();
    const reports = await listMyReports(actorFromUser(member.user), { page: 1, pageSize: 20 });
    const text = textOf(renderToString(MyReportsList({ reports })));
    expect(text).toContain("You haven't reported anything");
  });

  it("is in the settings navigation for every account, sample accounts included", () => {
    expect(accountSettingsNav(true).map((item) => item.id)).toContain("reports");
    expect(accountSettingsNav(false).map((item) => item.id)).toEqual(["account", "email", "reports"]);
  });
});
