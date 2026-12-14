import "server-only";

/**
 * Dashboards (F9): the freelancer home (/dashboard) and the client home
 * (/client/dashboard). Reached only through those member-only pages.
 */
export { getClientDashboard } from "./client";
export { getFreelancerDashboard, RECOMMENDED_JOBS_LIMIT, type DashboardOptions } from "./freelancer";
export type * from "./types";
