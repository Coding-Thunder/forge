import "server-only";
import type { QueryFilter, Types } from "mongoose";
import { paginated, type PageParams, type Paginated } from "@/lib/pagination";
import { istDateEndExclusive, istDateStart } from "@/lib/validation/admin";
import { isObjectIdLike, searchParamText, type SearchParamsRecord } from "@/lib/validation/common";
import { connectDB } from "@/server/db/connect";
import { toIso, toObjectId } from "@/server/db/dto";
import { paginateModel, type LeanDocument } from "@/server/db/pagination";
import { AuditLogModel, type AuditLogAttrs } from "@/server/models/audit-log";
import { UserModel } from "@/server/models/user";
import { assertAdminPermission, loadUserRefs, userRefOrMissing, type AdminUserRefDTO, type AdminViewer } from "./shared";

/**
 * Audit log reading for the admin console (F8, admin.audit.read). Metadata is
 * redacted when written; it is redacted again here and flattened to a
 * key-value list for display.
 */

type LeanAuditLog = LeanDocument<AuditLogAttrs>;

export interface AuditMetadataItemDTO {
  key: string;
  value: string;
}

export interface AdminAuditEntryDTO {
  id: string;
  action: string;
  actor: AdminUserRefDTO | null;
  actorRole: string | null;
  targetType: string;
  targetId: string | null;
  targetUser: AdminUserRefDTO | null;
  supportSessionId: string | null;
  metadata: AuditMetadataItemDTO[];
  ip: string | null;
  createdAt: string;
}

const MAX_METADATA_ITEMS = 40;
/** Same key rule as the logger's redaction; entries are redacted when written, this is a second guard. */
const SENSITIVE_KEY = /pass(word)?|secret|token|authorization|cookie|api[-_]?key|signature|card|cvv|otp|credential/i;
const MAX_VALUE_LENGTH = 300;

function displayValue(value: unknown): string {
  if (value === null || value === undefined) return "—";
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "object" && value !== null && "toHexString" in value && typeof value.toHexString === "function") {
    return String(value.toHexString());
  }
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return JSON.stringify(value);
}

function clip(text: string): string {
  return text.length > MAX_VALUE_LENGTH ? `${text.slice(0, MAX_VALUE_LENGTH - 1)}…` : text;
}

/** `{ a: { b: 1 }, list: [{ c: 2 }] }` → a.b = 1, list.0.c = 2 (capped, sensitive keys redacted). */
export function flattenAuditMetadata(metadata: unknown): AuditMetadataItemDTO[] {
  const items: AuditMetadataItemDTO[] = [];
  const visit = (value: unknown, path: string, depth: number) => {
    if (items.length >= MAX_METADATA_ITEMS) return;
    const lastKey = path.split(".").pop() ?? "";
    if (lastKey && SENSITIVE_KEY.test(lastKey)) {
      items.push({ key: path, value: "[redacted]" });
      return;
    }
    const isPlainObject =
      typeof value === "object" && value !== null && !Array.isArray(value) && !(value instanceof Date) && !("toHexString" in value);
    if (depth < 4 && Array.isArray(value) && value.some((entry) => typeof entry === "object" && entry !== null)) {
      value.forEach((entry, index) => visit(entry, path ? `${path}.${index}` : String(index), depth + 1));
      return;
    }
    if (depth < 4 && isPlainObject) {
      const entries = Object.entries(value as Record<string, unknown>);
      if (entries.length === 0 && path) items.push({ key: path, value: "—" });
      for (const [key, entry] of entries) visit(entry, path ? `${path}.${key}` : key, depth + 1);
      return;
    }
    if (!path) return;
    const text = Array.isArray(value) ? value.map(displayValue).join(", ") : displayValue(value);
    items.push({ key: path, value: clip(text) });
  };
  visit(metadata, "", 0);
  return items;
}

function idOrNull(value: Types.ObjectId | null | undefined): string | null {
  return value ? value.toHexString() : null;
}

/** Maps audit documents to DTOs (one batched user lookup). */
export async function toAuditEntries(docs: LeanAuditLog[]): Promise<AdminAuditEntryDTO[]> {
  const refs = await loadUserRefs(docs.flatMap((doc) => [doc.actor, doc.targetUser]));
  return docs.map((doc) => ({
    id: doc._id.toHexString(),
    action: doc.action,
    actor: userRefOrMissing(refs, doc.actor),
    actorRole: doc.actorRole ?? null,
    targetType: doc.targetType,
    targetId: doc.targetId ?? null,
    targetUser: userRefOrMissing(refs, doc.targetUser),
    supportSessionId: idOrNull(doc.supportSession),
    metadata: flattenAuditMetadata(doc.metadata ?? {}),
    ip: doc.ip ?? null,
    createdAt: toIso(doc.createdAt),
  }));
}

export interface AuditLogFilters {
  /** Actor email or user id. */
  actor?: string;
  /** Action prefix, e.g. "user." or "payments.refund". */
  action?: string;
  /** Target user email or user id. */
  target?: string;
  /** India dates, "YYYY-MM-DD", inclusive. */
  from?: string;
  to?: string;
}

export function parseAuditLogFilters(query: SearchParamsRecord): AuditLogFilters {
  const date = (value: string | undefined) => (value && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : undefined);
  return {
    actor: searchParamText(query.actor, 254),
    action: searchParamText(query.action, 100),
    target: searchParamText(query.target, 254),
    from: date(searchParamText(query.from, 10)),
    to: date(searchParamText(query.to, 10)),
  };
}

/** A user id from an id or an email; null when no such account exists. */
async function resolveUserId(value: string): Promise<Types.ObjectId | null> {
  const text = value.trim();
  if (/^[a-f0-9]{24}$/i.test(text)) return toObjectId(text.toLowerCase());
  const user = await UserModel.findOne({ email: text.toLowerCase() }).select({ _id: 1 }).lean();
  return user ? user._id : null;
}

export interface AuditLogPageDTO extends Paginated<AdminAuditEntryDTO> {
  /** Filters naming an account that does not exist ("actor", "target"). */
  unknownAccounts: Array<"actor" | "target">;
}

export async function listAuditLogs(viewer: AdminViewer, filters: AuditLogFilters, params: PageParams): Promise<AuditLogPageDTO> {
  assertAdminPermission(viewer, "admin.audit.read");
  await connectDB();
  const query: QueryFilter<AuditLogAttrs> = {};
  const unknownAccounts: Array<"actor" | "target"> = [];
  if (filters.actor) {
    const actorId = await resolveUserId(filters.actor);
    if (actorId) query.actor = actorId;
    else unknownAccounts.push("actor");
  }
  if (filters.target) {
    const targetId = await resolveUserId(filters.target);
    if (targetId) query.targetUser = targetId;
    else unknownAccounts.push("target");
  }
  if (unknownAccounts.length > 0) return { ...paginated([], 0, params), unknownAccounts };
  if (filters.action) query.action = { $regex: `^${filters.action.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}` };
  const from = istDateStart(filters.from);
  const to = istDateEndExclusive(filters.to);
  if (from || to) query.createdAt = { ...(from ? { $gte: from } : {}), ...(to ? { $lt: to } : {}) };

  const page = await paginateModel(AuditLogModel, query, { params, sort: { createdAt: -1, _id: -1 }, map: (doc) => doc });
  return { ...page, items: await toAuditEntries(page.items), unknownAccounts };
}

/** The latest audit entries about one user (as the target), newest first. */
export async function listUserAuditEntries(viewer: AdminViewer, userId: string, limit = 10): Promise<AdminAuditEntryDTO[]> {
  assertAdminPermission(viewer, "admin.audit.read");
  if (!isObjectIdLike(userId)) return [];
  await connectDB();
  const docs = await AuditLogModel.find({ targetUser: toObjectId(userId.toLowerCase()) })
    .sort({ createdAt: -1, _id: -1 })
    .limit(limit)
    .lean<LeanAuditLog[]>();
  return toAuditEntries(docs);
}
