import "server-only";
import { Schema, type HydratedDocument, type Types } from "mongoose";
import { FILE_VISIBILITIES, UPLOAD_PURPOSES, type FileVisibility, type UploadPurpose } from "@/lib/domain/enums";
import { demoFields, registerModel, type DemoAttrs, type TimestampAttrs } from "./_shared";

/**
 * files: metadata for every uploaded file (the bytes live in the storage
 * driver under `key`). Uploads start with no `contexts`; services record what
 * a file is attached to with `attachFileContext()` (a file may be attached to
 * more than one record), and `assertCanReadFile()` uses those contexts to
 * decide who may read a PRIVATE file (docs/ARCHITECTURE.md §20).
 *
 * Owner: A2 (auth and platform core).
 */

export const FILE_CONTEXT_TYPES = [
  "JOB",
  "PROPOSAL",
  "CONVERSATION",
  "CONTRACT",
  "MILESTONE",
  "DISPUTE",
  "PORTFOLIO",
  "PROFILE",
] as const;
export type FileContextType = (typeof FILE_CONTEXT_TYPES)[number];

export interface FileContextAttrs {
  type: FileContextType;
  id: Types.ObjectId;
}

export interface FileAttrs extends DemoAttrs, TimestampAttrs {
  key: string;
  owner: Types.ObjectId;
  purpose: UploadPurpose;
  visibility: FileVisibility;
  mimeType: string;
  size: number;
  originalName: string;
  contexts: FileContextAttrs[];
}

export type FileDocument = HydratedDocument<FileAttrs>;

const fileContextSchema = new Schema<FileContextAttrs>(
  {
    type: { type: String, enum: FILE_CONTEXT_TYPES, required: true },
    id: { type: Schema.Types.ObjectId, required: true },
  },
  { _id: false },
);

const fileSchema = new Schema<FileAttrs>(
  {
    key: { type: String, required: true, maxlength: 512 },
    owner: { type: Schema.Types.ObjectId, ref: "User", required: true },
    purpose: { type: String, enum: UPLOAD_PURPOSES, required: true },
    visibility: { type: String, enum: FILE_VISIBILITIES, required: true },
    mimeType: { type: String, required: true, maxlength: 255 },
    size: { type: Number, required: true, min: 0 },
    originalName: { type: String, required: true, maxlength: 255 },
    contexts: { type: [fileContextSchema], default: [] },
    ...demoFields,
  },
  { collection: "files", timestamps: true },
);

fileSchema.index({ key: 1 }, { unique: true });
fileSchema.index({ owner: 1, createdAt: -1 });
fileSchema.index({ "contexts.type": 1, "contexts.id": 1 });

export const FileModel = registerModel<FileAttrs>("File", fileSchema);
