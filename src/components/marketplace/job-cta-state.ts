import type { Role } from "@/lib/domain/enums";
import type { JobDetailDTO, JobViewerStateDTO } from "@/server/services/marketplace/types";

/**
 * What the job page offers its viewer (isomorphic, no React), kept apart
 * from the panel so it can be unit-tested.
 */

export interface JobCtaViewer {
  role: Role | null;
  isDemo: boolean;
  /** Support view: everything is read-only. */
  readOnly: boolean;
}

/** Text for a real account looking at a sample job (and the reverse), §17. */
export const DEMO_JOB_NOTE = "This is a sample listing in FORGE's simulated marketplace, so it can't receive proposals.";
export const DEMO_ACCOUNT_JOB_NOTE = "Demo accounts can only apply to sample listings in FORGE's simulated marketplace.";

export type JobCtaState =
  | { kind: "owner" }
  | { kind: "admin" }
  | { kind: "client" }
  | { kind: "other-role" }
  | { kind: "demo-job" }
  | { kind: "demo-account" }
  | { kind: "applied"; proposalId: string }
  | { kind: "closed" }
  | { kind: "read-only" }
  | { kind: "apply" };

/**
 * What the job page offers the viewer, in order: the job's client manages
 * it; admins and other clients cannot apply; data-realm mismatches get a
 * plain note (§17); a freelancer with a proposal is sent to it; closed jobs
 * say so; support view is read-only; otherwise "Apply now".
 */
export function jobCtaState(job: JobDetailDTO, viewerState: JobViewerStateDTO, viewer: JobCtaViewer): JobCtaState {
  if (viewerState.isOwner) return { kind: "owner" };
  if (viewerState.isAdmin) return { kind: "admin" };
  if (viewer.role === "CLIENT") return { kind: "client" };
  if (viewer.role !== "FREELANCER") return { kind: "other-role" };
  if (job.isDemo && !viewer.isDemo) return { kind: "demo-job" };
  if (!job.isDemo && viewer.isDemo) return { kind: "demo-account" };
  if (viewerState.proposal) return { kind: "applied", proposalId: viewerState.proposal.id };
  if (job.status !== "OPEN") return { kind: "closed" };
  if (viewer.readOnly) return { kind: "read-only" };
  return { kind: "apply" };
}
