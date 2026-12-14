"use server";

import { revalidatePath } from "next/cache";
import type { JobStatus } from "@/lib/domain/enums";
import { createJobSchema, jobIdSchema, updateJobSchema } from "@/lib/validation/jobs";
import {
  closeJob,
  createJob,
  deleteDraft,
  pauseJob,
  publishJob,
  reopenJob,
  updateJob,
  type JobMutationResult,
} from "@/server/services/jobs/service";
import { createAction } from "./_lib/action";

/**
 * Client job management actions (F4). Membership is required (Payment
 * Shield default); ownership, status rules and plan limits live in
 * `services/jobs/service.ts`. Publishing and reopening need a verified email
 * (checked by the service, so drafts can be saved before verification).
 */

interface JobActionData {
  jobId: string;
  slug: string;
  status: JobStatus;
}

function revalidateJobPages(job: { jobId: string; slug?: string }): void {
  revalidatePath("/client/jobs");
  revalidatePath(`/client/jobs/${job.jobId}`);
  revalidatePath("/client/dashboard");
  revalidatePath("/client/applications");
  revalidatePath("/jobs");
  revalidatePath("/explore");
  if (job.slug) revalidatePath(`/jobs/${job.slug}`);
}

function toData(result: JobMutationResult): JobActionData {
  return { jobId: result.jobId, slug: result.slug, status: result.status };
}

export const createJobAction = createAction({
  name: "jobs.create",
  schema: createJobSchema,
  roles: ["CLIENT"],
  permission: "job.create",
  rateLimit: { limit: 30, windowSec: 3600 },
  successMessage: (data: JobActionData) => (data.status === "OPEN" ? "Job published." : "Draft saved."),
  handler: async (input, { actor }): Promise<JobActionData> => {
    const { publish, ...values } = input;
    const result = await createJob(actor, values, { publish });
    revalidateJobPages(result);
    return toData(result);
  },
});

export const updateJobAction = createAction({
  name: "jobs.update",
  schema: updateJobSchema,
  roles: ["CLIENT"],
  permission: "job.manage_own",
  rateLimit: { limit: 60, windowSec: 3600 },
  successMessage: (data: JobActionData) => (data.status === "DRAFT" ? "Draft saved." : "Job updated."),
  handler: async (input, { actor }): Promise<JobActionData> => {
    const result = await updateJob(actor, input);
    revalidateJobPages(result);
    return toData(result);
  },
});

export const publishJobAction = createAction({
  name: "jobs.publish",
  schema: jobIdSchema,
  roles: ["CLIENT"],
  permission: "job.manage_own",
  requireVerifiedEmail: true,
  successMessage: "Job published.",
  handler: async (input, { actor }): Promise<JobActionData> => {
    const result = await publishJob(actor, input.jobId);
    revalidateJobPages(result);
    return toData(result);
  },
});

export const pauseJobAction = createAction({
  name: "jobs.pause",
  schema: jobIdSchema,
  roles: ["CLIENT"],
  permission: "job.manage_own",
  successMessage: "Job paused. It no longer appears in search.",
  handler: async (input, { actor }): Promise<JobActionData> => {
    const result = await pauseJob(actor, input.jobId);
    revalidateJobPages(result);
    return toData(result);
  },
});

export const reopenJobAction = createAction({
  name: "jobs.reopen",
  schema: jobIdSchema,
  roles: ["CLIENT"],
  permission: "job.manage_own",
  requireVerifiedEmail: true,
  successMessage: "Job reopened.",
  handler: async (input, { actor }): Promise<JobActionData> => {
    const result = await reopenJob(actor, input.jobId);
    revalidateJobPages(result);
    return toData(result);
  },
});

export const closeJobAction = createAction({
  name: "jobs.close",
  schema: jobIdSchema,
  roles: ["CLIENT"],
  permission: "job.manage_own",
  successMessage: "Job closed.",
  handler: async (input, { actor }): Promise<JobActionData> => {
    const result = await closeJob(actor, input.jobId);
    revalidateJobPages(result);
    return toData(result);
  },
});

export const deleteDraftAction = createAction({
  name: "jobs.delete_draft",
  schema: jobIdSchema,
  roles: ["CLIENT"],
  permission: "job.manage_own",
  successMessage: "Draft deleted.",
  handler: async (input, { actor }): Promise<{ jobId: string }> => {
    await deleteDraft(actor, input.jobId);
    revalidatePath("/client/jobs");
    revalidatePath("/client/dashboard");
    return { jobId: input.jobId };
  },
});
