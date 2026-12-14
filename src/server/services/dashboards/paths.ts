import "server-only";
import type { Route } from "next";
import { asRoute } from "@/server/auth/redirects";

/**
 * Links from the dashboards to other domains' pages (docs/ARCHITECTURE.md
 * §24), with the query parameters those pages read.
 */

export type DashboardParty = "FREELANCER" | "CLIENT";

export function contractPath(party: DashboardParty, contractId: string): Route {
  return asRoute(party === "CLIENT" ? `/client/contracts/${contractId}` : `/dashboard/projects/${contractId}`);
}

export function freelancerProposalPath(proposalId: string): Route {
  return asRoute(`/dashboard/applications/${proposalId}`);
}

/** A proposal opened in the applicant drawer of its job. */
export function clientProposalPath(jobId: string, proposalId: string): Route {
  return asRoute(`/client/jobs/${jobId}?tab=applicants&proposal=${proposalId}`);
}

/** The applicants of a job that still wait for a first decision. */
export function clientNewApplicantsPath(jobId: string): Route {
  return asRoute(`/client/jobs/${jobId}?tab=applicants&status=SUBMITTED`);
}

export function clientJobPath(jobId: string, tab?: "invite"): Route {
  return asRoute(tab ? `/client/jobs/${jobId}?tab=${tab}` : `/client/jobs/${jobId}`);
}

export const FREELANCER_INVITATIONS_PATH: Route = asRoute("/dashboard/invitations");
