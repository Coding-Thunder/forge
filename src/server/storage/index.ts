import "server-only";
import { randomBytes } from "node:crypto";
import type { ClientSession, Types } from "mongoose";
import type { FileVisibility, UploadPurpose } from "@/lib/domain/enums";
import { can, type Permission } from "@/server/auth/rbac";
import type { Actor, Viewer } from "@/server/auth/viewer";
import { connectDB } from "@/server/db/connect";
import { isObjectIdString, toObjectId } from "@/server/db/dto";
import {
  DemoRestrictedError,
  MembershipRequiredError,
  NotFoundError,
  UnauthenticatedError,
  ValidationError,
} from "@/server/errors";
import { logger } from "@/server/logger";
import { ContractModel } from "@/server/models/contract";
import { ConversationModel } from "@/server/models/conversation";
import { DisputeModel } from "@/server/models/dispute";
import { FileModel, type FileAttrs, type FileContextAttrs, type FileContextType } from "@/server/models/file";
import { JobModel } from "@/server/models/job";
import { JobInvitationModel } from "@/server/models/job-invitation";
import { MessageModel } from "@/server/models/message";
import { MilestoneModel } from "@/server/models/milestone";
import { PortfolioProjectModel } from "@/server/models/portfolio-project";
import { ProposalModel } from "@/server/models/proposal";
import { getStorageDriver } from "./driver";
import {
  allowedExtensions,
  describeTypes,
  EXTENSIONS_BY_MIME,
  formatMegabytes,
  isImageMime,
  MIME,
  STORED_EXTENSION,
  UPLOAD_RULES,
  type SupportedMime,
} from "./rules";
import { sniffMime } from "./sniff";

/**
 * File storage service (docs/ARCHITECTURE.md §20).
 *
 * - `storeUpload` checks the purpose's size limit and extension allow-list,
 *   sniffs the real type from the bytes, stores the object under a random key
 *   and records a `files` document owned by the actor.
 * - Services attach uploaded files to their records: `getOwnedFileRefs`
 *   (the files must belong to the actor) and `attachFileContext` (records the
 *   job, proposal, conversation, milestone or dispute the file belongs to).
 * - `assertCanReadFile` decides who may open a PRIVATE file: its owner,
 *   admins with the matching permission, and the parties of the records it is
 *   attached to (from `contexts`, or found through the records' FileRefs).
 * - Payment Shield (§18): uploading an avatar, company logo or portfolio image
 *   needs only a signed-in account (onboarding uses them); every other purpose
 *   requires membership access. Parties other than the owner need membership
 *   access to open a PRIVATE file.
 */

export type { UploadPurpose } from "@/lib/domain/enums";
export { MAX_UPLOAD_BYTES, UPLOAD_RULES, type UploadRule } from "./rules";
export { getStorageDriver, isStorageKey, resetStorageDriver } from "./driver";
export type { FileContextType } from "@/server/models/file";

/** Upload purposes that do not require membership access (§18). */
export const MEMBERSHIP_EXEMPT_UPLOAD_PURPOSES: ReadonlySet<UploadPurpose> = new Set<UploadPurpose>([
  "AVATAR",
  "COMPANY_LOGO",
  "PORTFOLIO_IMAGE",
]);

export interface FileRefDTO {
  file: string;
  url: string;
  name: string;
  size: number;
  mimeType: string;
}

/** Lifetime of the provider's download URLs for PRIVATE files (S3). */
export const PRIVATE_URL_TTL_SEC = 300;
const PUBLIC_CACHE_CONTROL = "public, max-age=31536000, immutable";
const PRIVATE_CACHE_CONTROL = "private, no-store";
const MAX_NAME_LENGTH = 200;
const FILE_ROUTE_PREFIX = "/api/files/";

/** Admin permission that opens PRIVATE files of each purpose outside a support view. */
const ADMIN_READ_PERMISSION: Record<UploadPurpose, Permission> = {
  AVATAR: "admin.users.read",
  COMPANY_LOGO: "admin.users.read",
  PORTFOLIO_IMAGE: "admin.users.read",
  JOB_ATTACHMENT: "admin.jobs.moderate",
  PROPOSAL_ATTACHMENT: "admin.applications.read",
  MESSAGE_ATTACHMENT: "support.view_messages",
  DELIVERABLE: "admin.contracts.read",
  DISPUTE_EVIDENCE: "admin.disputes.manage",
};

type LeanFile = FileAttrs & { _id: Types.ObjectId };

// Names, keys and URLs ------------------------------------------------------------

/** A display name safe to store and to send back in Content-Disposition. */
export function sanitizeFileName(raw: string): string {
  const base = raw.split(/[\\/]/).pop() ?? "";
  const cleaned = base
    .normalize("NFC")
    .replace(/[\u0000-\u001f\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, "")
    .replace(/[<>:"|?*]/g, "_")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^\.+/, "");
  if (cleaned.length <= MAX_NAME_LENGTH) return cleaned;
  const dot = cleaned.lastIndexOf(".");
  const extension = dot > 0 && cleaned.length - dot <= 10 ? cleaned.slice(dot) : "";
  return cleaned.slice(0, MAX_NAME_LENGTH - extension.length).trimEnd() + extension;
}

/** Lowercase extension without the dot, or null. */
export function fileExtension(name: string): string | null {
  const dot = name.lastIndexOf(".");
  if (dot <= 0 || dot === name.length - 1) return null;
  return name.slice(dot + 1).toLowerCase();
}

function buildKey(visibility: FileVisibility, purpose: UploadPurpose, extension: string, now = new Date()): string {
  const year = String(now.getUTCFullYear());
  const month = String(now.getUTCMonth() + 1).padStart(2, "0");
  const folder = purpose.toLowerCase().replace(/_/g, "-");
  return `${visibility.toLowerCase()}/${folder}/${year}/${month}/${randomBytes(16).toString("hex")}.${extension}`;
}

/** The URL a FileRef carries: the provider's public URL for PUBLIC files when configured, else /api/files/<key>. */
export function fileUrlFor(file: { key: string; visibility: FileVisibility }): string {
  if (file.visibility === "PUBLIC") {
    const direct = getStorageDriver().publicUrl(file.key);
    if (direct) return direct;
  }
  return `${FILE_ROUTE_PREFIX}${file.key}`;
}

function toFileRef(file: Pick<LeanFile, "_id" | "key" | "visibility" | "originalName" | "size" | "mimeType">): FileRefDTO {
  return {
    file: file._id.toHexString(),
    url: fileUrlFor(file),
    name: file.originalName,
    size: file.size,
    mimeType: file.mimeType,
  };
}

/** `inline` for images, `attachment` for everything else, with an ASCII fallback name. */
export function contentDisposition(name: string, mimeType: string): string {
  const type = isImageMime(mimeType) ? "inline" : "attachment";
  const fallback = name.replace(/[^\x20-\x7e]/g, "_").replace(/["\\;]/g, "_") || "file";
  const encoded = encodeURIComponent(name).replace(/['()*]/g, (character) => `%${character.charCodeAt(0).toString(16).toUpperCase()}`);
  return `${type}; filename="${fallback}"; filename*=UTF-8''${encoded}`;
}

// Upload ---------------------------------------------------------------------------

function fileError(message: string): ValidationError {
  return new ValidationError(message, { file: [message] });
}

/** The type to store: the sniffed type when the extension agrees (images may swap extensions; an Office file named .zip is a ZIP). */
function reconcileType(sniffed: SupportedMime, extension: string): SupportedMime | null {
  if (EXTENSIONS_BY_MIME[sniffed].includes(extension)) return sniffed;
  if (isImageMime(sniffed) && [MIME.jpeg, MIME.png, MIME.webp].some((mime) => EXTENSIONS_BY_MIME[mime].includes(extension))) {
    return sniffed;
  }
  if (extension === "zip" && (sniffed === MIME.docx || sniffed === MIME.xlsx || sniffed === MIME.pptx)) return MIME.zip;
  return null;
}

export async function storeUpload(actor: Actor, purpose: UploadPurpose, file: File): Promise<FileRefDTO> {
  // Showcase demo accounts are shared; they must not become anonymous file hosting.
  if (actor.isDemo) throw new DemoRestrictedError("Sample accounts can't upload files.");
  const rule = UPLOAD_RULES[purpose];
  if (!rule) throw new ValidationError(undefined, { purpose: ["Choose what the file is for."] });
  if (!MEMBERSHIP_EXEMPT_UPLOAD_PURPOSES.has(purpose) && !actor.membership.hasAccess) {
    throw new MembershipRequiredError("An active FORGE membership is required to attach files. See the membership page for details.");
  }

  const name = sanitizeFileName(file.name);
  const extension = fileExtension(name);
  if (!name || !extension) throw fileError("The file needs a name with an extension, like report.pdf.");
  if (!allowedExtensions(rule).includes(extension)) {
    throw fileError(`This type of file is not accepted here. Use ${describeTypes(rule)}.`);
  }
  if (file.size === 0) throw fileError("The file is empty.");
  if (file.size > rule.maxBytes) throw fileError(`The file is larger than ${formatMegabytes(rule.maxBytes)}.`);

  const bytes = new Uint8Array(await file.arrayBuffer());
  if (bytes.byteLength === 0) throw fileError("The file is empty.");
  if (bytes.byteLength > rule.maxBytes) throw fileError(`The file is larger than ${formatMegabytes(rule.maxBytes)}.`);

  const sniffed = sniffMime(bytes);
  if (!sniffed) throw fileError(`We could not recognise this file. Use ${describeTypes(rule)}.`);
  const mimeType = reconcileType(sniffed, extension);
  if (!mimeType) throw fileError(`The file's content does not match its .${extension} extension.`);
  if (!rule.mime.includes(mimeType)) throw fileError(`This type of file is not accepted here. Use ${describeTypes(rule)}.`);

  const key = buildKey(rule.visibility, purpose, STORED_EXTENSION[mimeType]);
  const driver = getStorageDriver();
  await driver.put(key, bytes, {
    contentType: mimeType,
    cacheControl: rule.visibility === "PUBLIC" ? PUBLIC_CACHE_CONTROL : PRIVATE_CACHE_CONTROL,
  });

  try {
    await connectDB();
    const created = await FileModel.create({
      key,
      owner: toObjectId(actor.id),
      purpose,
      visibility: rule.visibility,
      mimeType,
      size: bytes.byteLength,
      originalName: name,
      contexts: [],
      isDemo: actor.isDemo,
    });
    logger.info("storage.uploaded", { fileId: created._id.toHexString(), purpose, size: bytes.byteLength, mimeType });
    return toFileRef(created);
  } catch (error) {
    await driver.remove(key).catch((cleanupError: unknown) => {
      logger.warn("storage.cleanup_failed", { key, error: cleanupError });
    });
    throw error;
  }
}

// Attaching files to records ---------------------------------------------------------

/**
 * FileRefs for files the actor uploaded, in the order given (duplicates
 * removed). Throws a ValidationError on `field` when a file is unknown,
 * belongs to someone else or was uploaded for another purpose.
 */
export async function getOwnedFileRefs(
  actor: Pick<Actor, "id">,
  fileIds: readonly string[],
  options: { purposes?: readonly UploadPurpose[]; field?: string } = {},
): Promise<FileRefDTO[]> {
  const field = options.field ?? "attachments";
  if (!fileIds.every(isObjectIdString)) throw new ValidationError(undefined, { [field]: ["One of the files is invalid. Upload it again."] });
  const ids = [...new Set(fileIds.map((id) => id.toLowerCase()))];
  if (ids.length === 0) return [];

  await connectDB();
  const files = await FileModel.find({ _id: { $in: ids.map(toObjectId) }, owner: toObjectId(actor.id) })
    .select({ key: 1, visibility: 1, originalName: 1, size: 1, mimeType: 1, purpose: 1 })
    .lean();
  const byId = new Map(files.map((file) => [file._id.toHexString(), file]));
  const refs: FileRefDTO[] = [];
  for (const id of ids) {
    const file = byId.get(id);
    if (!file) throw new ValidationError(undefined, { [field]: ["One of the files could not be found. Upload it again."] });
    if (options.purposes && !options.purposes.includes(file.purpose)) {
      throw new ValidationError(undefined, { [field]: [`${file.originalName} cannot be used here. Upload it again.`] });
    }
    refs.push(toFileRef(file));
  }
  return refs;
}

/**
 * Records that the actor's files are attached to a record, so the record's
 * parties may open them. Files owned by someone else are left untouched.
 */
export async function attachFileContext(
  actor: Pick<Actor, "id">,
  fileIds: readonly string[],
  context: { type: FileContextType; id: string },
  session: ClientSession | null = null,
): Promise<void> {
  const ids = [...new Set(fileIds.filter(isObjectIdString).map((id) => id.toLowerCase()))].map(toObjectId);
  if (ids.length === 0 || !isObjectIdString(context.id)) return;
  await connectDB();
  await FileModel.updateMany(
    { _id: { $in: ids }, owner: toObjectId(actor.id) },
    { $addToSet: { contexts: { type: context.type, id: toObjectId(context.id) } } },
    { session: session ?? undefined },
  );
}

// Reading ------------------------------------------------------------------------------

export async function getFileUrl(fileId: string): Promise<string> {
  if (!isObjectIdString(fileId)) throw new NotFoundError("File not found.");
  await connectDB();
  const file = await FileModel.findById(fileId).select({ key: 1, visibility: 1 }).lean();
  if (!file) throw new NotFoundError("File not found.");
  return fileUrlFor(file);
}

export async function findFileByKey(key: string): Promise<LeanFile | null> {
  await connectDB();
  return FileModel.findOne({ key }).lean();
}

/** Contexts recorded on the file, or found through the records that reference it. */
async function contextsOf(file: LeanFile): Promise<FileContextAttrs[]> {
  if (file.contexts.length > 0) return file.contexts;
  const fileId = file._id;
  const ids = (docs: { _id: Types.ObjectId }[]) => docs.map((doc) => doc._id);
  const as = (type: FileContextType, values: Types.ObjectId[]): FileContextAttrs[] => values.map((id) => ({ type, id }));
  switch (file.purpose) {
    case "JOB_ATTACHMENT":
      return as("JOB", ids(await JobModel.find({ "attachments.file": fileId }).select({ _id: 1 }).limit(5).lean()));
    case "PROPOSAL_ATTACHMENT":
      return as("PROPOSAL", ids(await ProposalModel.find({ "attachments.file": fileId }).select({ _id: 1 }).limit(5).lean()));
    case "MESSAGE_ATTACHMENT": {
      const messages = await MessageModel.find({ "attachments.file": fileId }).select({ conversation: 1 }).limit(5).lean();
      return as("CONVERSATION", messages.map((message) => message.conversation));
    }
    case "DELIVERABLE":
      return as("MILESTONE", ids(await MilestoneModel.find({ "submission.files.file": fileId }).select({ _id: 1 }).limit(5).lean()));
    case "DISPUTE_EVIDENCE":
      return as("DISPUTE", ids(await DisputeModel.find({ "evidence.file": fileId }).select({ _id: 1 }).limit(5).lean()));
    case "PORTFOLIO_IMAGE":
      return as("PORTFOLIO", ids(await PortfolioProjectModel.find({ "images.file": fileId }).select({ _id: 1 }).limit(5).lean()));
    case "AVATAR":
    case "COMPANY_LOGO":
      return [];
  }
}

async function isContractParty(contractId: Types.ObjectId, user: Types.ObjectId): Promise<boolean> {
  return Boolean(await ContractModel.exists({ _id: contractId, $or: [{ client: user }, { freelancer: user }] }));
}

async function isContextParty(context: FileContextAttrs, user: Types.ObjectId): Promise<boolean> {
  switch (context.type) {
    case "JOB": {
      const job = await JobModel.findById(context.id).select({ client: 1, status: 1, visibility: 1, moderation: 1, deletedAt: 1 }).lean();
      if (!job) return false;
      if (job.client.equals(user)) return true;
      const [applied, invited] = await Promise.all([
        ProposalModel.exists({ job: job._id, freelancer: user }),
        JobInvitationModel.exists({ job: job._id, freelancer: user }),
      ]);
      if (applied || invited) return true;
      return (
        job.visibility === "PUBLIC" && job.status !== "DRAFT" && job.moderation?.status !== "REMOVED" && !job.deletedAt
      );
    }
    case "PROPOSAL":
      return Boolean(await ProposalModel.exists({ _id: context.id, $or: [{ client: user }, { freelancer: user }] }));
    case "CONVERSATION":
      return Boolean(await ConversationModel.exists({ _id: context.id, participants: user }));
    case "CONTRACT":
      return isContractParty(context.id, user);
    case "MILESTONE": {
      const milestone = await MilestoneModel.findById(context.id).select({ contract: 1 }).lean();
      return milestone ? isContractParty(milestone.contract, user) : false;
    }
    case "DISPUTE": {
      const dispute = await DisputeModel.findById(context.id).select({ contract: 1, raisedBy: 1, against: 1 }).lean();
      if (!dispute) return false;
      if (dispute.raisedBy.equals(user) || dispute.against.equals(user)) return true;
      return isContractParty(dispute.contract, user);
    }
    case "PORTFOLIO":
    case "PROFILE":
      return false;
  }
}

function isMessageFile(file: LeanFile): boolean {
  return file.purpose === "MESSAGE_ATTACHMENT" || file.contexts.some((context) => context.type === "CONVERSATION");
}

/**
 * Throws unless `viewer` may open this (already loaded) file. Denials look
 * like a missing file; a party without membership access gets
 * MembershipRequiredError.
 */
export async function assertCanReadLoadedFile(viewer: Viewer | null, file: LeanFile): Promise<void> {
  if (file.visibility === "PUBLIC") return;
  if (!viewer) throw new UnauthenticatedError("Sign in to open this file.");
  const denied = new NotFoundError("File not found.");

  // Support view shows what the viewed user sees, except message content without Super Admin access.
  if (viewer.supportView && isMessageFile(file) && !viewer.supportView.canViewMessages) throw denied;

  const user = toObjectId(viewer.id);
  if (file.owner.equals(user)) return;
  if (!viewer.supportView && viewer.role && can(viewer.role, ADMIN_READ_PERMISSION[file.purpose])) return;

  for (const context of await contextsOf(file)) {
    if (!(await isContextParty(context, user))) continue;
    if (!viewer.membership.hasAccess) throw new MembershipRequiredError();
    return;
  }
  throw denied;
}

export async function assertCanReadFile(viewer: Viewer | null, fileId: string): Promise<void> {
  if (!isObjectIdString(fileId)) throw new NotFoundError("File not found.");
  await connectDB();
  const file = await FileModel.findById(fileId).lean();
  if (!file) throw new NotFoundError("File not found.");
  await assertCanReadLoadedFile(viewer, file);
}

// Serving ------------------------------------------------------------------------------

export type FileDelivery =
  | { kind: "redirect"; url: string; cacheControl: string }
  | { kind: "body"; body: Uint8Array<ArrayBuffer>; mimeType: string; contentDisposition: string; cacheControl: string; visibility: FileVisibility };

/**
 * What GET /api/files/<key> should send after the access check: the bytes
 * (local driver) or a redirect to the provider (S3: the public URL for
 * PUBLIC files when configured, otherwise a 5-minute signed URL).
 */
export async function resolveFileDelivery(viewer: Viewer | null, key: string): Promise<FileDelivery> {
  const file = await findFileByKey(key);
  if (!file) throw new NotFoundError("File not found.");
  await assertCanReadLoadedFile(viewer, file);

  const driver = getStorageDriver();
  const disposition = contentDisposition(file.originalName, file.mimeType);
  const cacheControl = file.visibility === "PUBLIC" ? PUBLIC_CACHE_CONTROL : PRIVATE_CACHE_CONTROL;

  if (driver.kind === "s3") {
    const direct = file.visibility === "PUBLIC" ? driver.publicUrl(file.key) : null;
    if (direct) return { kind: "redirect", url: direct, cacheControl: "public, max-age=3600" };
    const signed = await driver.signedUrl(file.key, {
      expiresInSec: PRIVATE_URL_TTL_SEC,
      contentType: file.mimeType,
      contentDisposition: disposition,
    });
    if (signed) return { kind: "redirect", url: signed, cacheControl: PRIVATE_CACHE_CONTROL };
  }

  const body = await driver.read(file.key);
  if (!body) {
    logger.error("storage.object_missing", { fileId: file._id.toHexString(), key: file.key });
    throw new NotFoundError("File not found.");
  }
  return { kind: "body", body, mimeType: file.mimeType, contentDisposition: disposition, cacheControl, visibility: file.visibility };
}
