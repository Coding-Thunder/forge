import { describe, expect, it, vi } from "vitest";
import { redirect } from "next/navigation";
import { logger } from "@/server/logger";
import { getNotificationSummary } from "@/server/notifications";
import { getClientSpendingSummary, getFreelancerEarningsSummary } from "@/server/services/billing/earnings";
import { getClientDashboard, getFreelancerDashboard } from "@/server/services/dashboards";
import { loadSection } from "@/server/services/dashboards/sections";
import { getRecommendedJobs } from "@/server/services/marketplace/jobs";
import { actorFromUser, createClientUser, createFreelancerUser, createJob, createProposal } from "../../factories";
import { setupTestDatabase } from "../../helpers/db";
import { isRedirectError } from "../../helpers/next";

/**
 * Sections that come from other domains fail on their own: the dashboard
 * still loads, the failed section reports `{ ok: false }` (the page shows an
 * error state there) and the failure is logged.
 */

vi.mock("@/server/services/marketplace/jobs", { spy: true });
vi.mock("@/server/services/billing/earnings", { spy: true });
vi.mock("@/server/notifications", { spy: true });

setupTestDatabase();

describe("dashboard sections", () => {
  it("freelancer: failing recommendations and earnings leave the rest of the dashboard intact", async () => {
    const errorLog = vi.spyOn(logger, "error").mockImplementation(() => undefined);
    vi.mocked(getRecommendedJobs).mockRejectedValueOnce(new Error("recommendations unavailable"));
    vi.mocked(getFreelancerEarningsSummary).mockRejectedValueOnce(new Error("billing unavailable"));
    const freelancer = await createFreelancerUser();
    await createProposal({ freelancer: freelancer._id });

    const dashboard = await getFreelancerDashboard(actorFromUser(freelancer));

    expect(dashboard.recommendedJobs).toEqual({ ok: false });
    expect(dashboard.earnings).toEqual({ ok: false });
    expect(dashboard.proposals.total).toBe(1);
    expect(dashboard.activity.ok).toBe(true);
    expect(dashboard.notifications.ok).toBe(true);
    expect(errorLog).toHaveBeenCalledWith("dashboards.section_failed", expect.objectContaining({ section: "recommendedJobs" }));
    expect(errorLog).toHaveBeenCalledWith("dashboards.section_failed", expect.objectContaining({ section: "earnings" }));
  });

  it("client: failing spending and notifications leave the rest of the dashboard intact", async () => {
    vi.spyOn(logger, "error").mockImplementation(() => undefined);
    vi.mocked(getClientSpendingSummary).mockRejectedValueOnce(new Error("billing unavailable"));
    vi.mocked(getNotificationSummary).mockRejectedValueOnce(new Error("notifications unavailable"));
    const client = await createClientUser();
    await createJob({ client: client._id });

    const dashboard = await getClientDashboard(actorFromUser(client));

    expect(dashboard.spending).toEqual({ ok: false });
    expect(dashboard.notifications).toEqual({ ok: false });
    expect(dashboard.jobs.open).toBe(1);
    expect(dashboard.activity.ok).toBe(true);
  });

  it("passes Next.js redirects through instead of reporting them as a failed section", async () => {
    const outcome = loadSection("profile", async () => redirect("/login"));
    await expect(outcome).rejects.toSatisfy(isRedirectError);
  });
});
