import "server-only";
import { Schema, model, models, type Model, type Types } from "mongoose";

/**
 * Shared schema pieces for every model.
 *
 * - `demoFields`: spread into any schema that can hold demo content.
 * - `softDeleteFields`: spread where soft deletion applies.
 * - `fileRefSchema`: embedded reference to an uploaded file.
 * - `registerModel`: idempotent model registration (safe under hot reload).
 */

export const demoFields = {
  isDemo: { type: Boolean, default: false, index: true },
  demoBatchId: { type: String, default: null },
} as const;

export interface DemoAttrs {
  isDemo: boolean;
  demoBatchId?: string | null;
}

export const softDeleteFields = {
  deletedAt: { type: Date, default: null },
} as const;

export interface SoftDeleteAttrs {
  deletedAt?: Date | null;
}

export interface TimestampAttrs {
  createdAt: Date;
  updatedAt: Date;
}

export interface FileRefAttrs {
  file: Types.ObjectId;
  url: string;
  name: string;
  size: number;
  mimeType: string;
}

export const fileRefSchema = new Schema<FileRefAttrs>(
  {
    file: { type: Schema.Types.ObjectId, ref: "File", required: true },
    url: { type: String, required: true, maxlength: 2048 },
    name: { type: String, required: true, maxlength: 255 },
    size: { type: Number, required: true, min: 0 },
    mimeType: { type: String, required: true, maxlength: 255 },
  },
  { _id: false },
);

/** Register a model once; reuse the existing one after hot reload. */
export function registerModel<T>(name: string, schema: Schema<T>): Model<T> {
  return (models[name] as Model<T> | undefined) ?? model<T>(name, schema);
}
