import "server-only";
import { Schema, type HydratedDocument, type Types } from "mongoose";
import { demoFields, registerModel, type DemoAttrs, type TimestampAttrs } from "./_shared";
import { requiredRef } from "./_fields";

/**
 * savedJobs: a user's bookmark of a job. Owner: F2. `isDemo` is copied from
 * the job. One per (user, job).
 *
 * Referential policy: deleted when the job is hard-deleted or when the demo
 * dataset is reset (including real users' bookmarks of demo jobs).
 */

export interface SavedJobAttrs extends DemoAttrs, TimestampAttrs {
  user: Types.ObjectId;
  job: Types.ObjectId;
}

export type SavedJobDocument = HydratedDocument<SavedJobAttrs>;

const savedJobSchema = new Schema<SavedJobAttrs>(
  {
    user: requiredRef("User"),
    job: requiredRef("Job"),
    ...demoFields,
  },
  { collection: "savedJobs", timestamps: true },
);

savedJobSchema.index({ user: 1, job: 1 }, { unique: true });
savedJobSchema.index({ user: 1, createdAt: -1 });
savedJobSchema.index({ job: 1 });

export const SavedJobModel = registerModel<SavedJobAttrs>("SavedJob", savedJobSchema);
