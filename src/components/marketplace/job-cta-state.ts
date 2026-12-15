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
 * it; admins moderate it; every real account on a sample job, client or
 * freelancer, gets the sample note (§17); other clients cannot apply; a
 * sample account on a real job gets its own note; a freelancer with a
 * proposal is sent to it; closed jobs say so; support view is read-only;
 * otherwise "Apply now".
 */
export function jobCtaState(job: JobDetailDTO, viewerState: JobViewerStateDTO, viewer: JobCtaViewer): JobCtaState {
  if (viewerState.isOwner) return { kind: "owner" };
  if (viewerState.isAdmin) return { kind: "admin" };
  if (job.isDemo && !viewer.isDemo) return { kind: "demo-job" };
  if (viewer.role === "CLIENT") return { kind: "client" };
  if (viewer.role !== "FREELANCER") return { kind: "other-role" };
  if (!job.isDemo && viewer.isDemo) return { kind: "demo-account" };
  if (viewerState.proposal) return { kind: "applied", proposalId: viewerState.proposal.id };
  if (job.status !== "OPEN") return { kind: "closed" };
  if (viewer.readOnly) return { kind: "read-only" };
  return { kind: "apply" };
}
