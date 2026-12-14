import "server-only";
import type { Viewer } from "@/server/auth/viewer";
import { getEntitlements, kolkataMonthRange } from "@/server/billing/entitlements";
import { connectDB } from "@/server/db/connect";
import { toObjectId } from "@/server/db/dto";
import { ForbiddenError } from "@/server/errors";
import { JobInvitationModel } from "@/server/models/job-invitation";
import { SavedJobModel } from "@/server/models/saved-job";
import { getFreelancerEarningsSummary } from "@/server/services/billing/earnings";
import type { FreelancerEarningsSummary } from "@/server/services/billing/types";
import { getRecommendedJobs } from "@/server/services/marketplace/jobs";
import { getProfileChecklist } from "@/server/services/profile/completion";
import { loadRecentActivity } from "./activity";
import { activeContracts, contractCounts, proposalCounts } from "./counts";
import { loadNotificationsPreview, loadSection } from "./sections";
import type { FreelancerDashboardDTO, FreelancerEarningsDTO } from "./types";
import { weeklyProposalCounts } from "./weekly";

/**
 * The freelancer home (/dashboard, F9). Only reached from the member-only
 * page, which runs `requireRole("FREELANCER")` (membership required, §18).
 * Every number is a query scoped to the viewer and the viewer's data realm;
 * all queries run in parallel. Sections that come from other domains load
 * on their own (see `loadSection`). No side effects, so it is safe in a
 * support view.
 */

export const RECOMMENDED_JOBS_LIMIT = 5;

export interface DashboardOptions {
  /** The current time (tests pin it); weeks and months are Asia/Kolkata ones. */
  now?: Date;
}

/** "Paid through FORGE" and "Recorded outside FORGE" stay separate; pending money is shown on its own. */
export function toFreelancerEarnings(summary: FreelancerEarningsSummary): FreelancerEarningsDTO {
  return {
    paidOnPlatform: summary.paidOnPlatform,
    recordedOffPlatform: summary.confirmedOffPlatform,
    pendingPayments: summary.approvedUnpaid + summary.awaitingConfirmation,
    approvedUnpaid: summary.approvedUnpaid,
    awaitingConfirmation: summary.awaitingConfirmation,
    isDemo: summary.isDemo,
  };
}

export async function getFreelancerDashboard(viewer: Viewer, options: DashboardOptions = {}): Promise<FreelancerDashboardDTO> {
  if (viewer.role !== "FREELANCER") throw new ForbiddenError("Only freelancers have a freelancer dashboard.");
  const now = options.now ?? new Date();
  await connectDB();
  const userId = toObjectId(viewer.id);
  const realm = { isDemo: viewer.isDemo };

  const [proposals, contracts, savedJobs, invitations, weekly, profile, earnings, usage, activity, recommendedJobs, notifications] =
    await Promise.all([
      proposalCounts({ freelancer: userId, ...realm }),
      contractCounts({ freelancer: userId, ...realm }),
      SavedJobModel.countDocuments({ user: userId, ...realm }),
      JobInvitationModel.countDocuments({ freelancer: userId, ...realm, status: "PENDING", expiresAt: { $gt: now } }),
      weeklyProposalCounts({ party: "freelancer", userId, isDemo: viewer.isDemo }, now),
      loadSection("profile", () => getProfileChecklist(viewer.id)),
      loadSection("earnings", async () => toFreelancerEarnings(await getFreelancerEarningsSummary(viewer.id))),
      loadSection("usage", async () => {
        const entitlements = await getEntitlements(viewer.id);
        return {
          used: entitlements.proposalsUsedThisMonth,
          limit: entitlements.proposalsPerMonth,
          resetsAt: kolkataMonthRange(now).end.toISOString(),
        };
      }),
      loadSection("activity", () => loadRecentActivity({ userId, party: "FREELANCER", isDemo: viewer.isDemo })),
      loadSection("recommendedJobs", () => getRecommendedJobs(viewer, RECOMMENDED_JOBS_LIMIT)),
      loadSection("notifications", () => loadNotificationsPreview(viewer)),
    ]);

  return {
    isDemo: viewer.isDemo,
    profile,
    proposals,
    projects: { active: activeContracts(contracts), completed: contracts.COMPLETED, offers: contracts.PENDING_ACCEPTANCE },
    savedJobs,
    invitations,
    earnings,
    usage,
    weekly,
    activity,
    recommendedJobs,
    notifications,
  };
}
