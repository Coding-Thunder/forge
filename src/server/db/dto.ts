import "server-only";
import { Types } from "mongoose";

/**
 * Helpers for mapping lean Mongoose results to DTOs (plain, serializable
 * objects): ids become strings, dates become ISO strings.
 */

type IdLike = Types.ObjectId | string | { _id: Types.ObjectId | string } | null | undefined;

export function toId(value: IdLike): string {
  if (value === null || value === undefined) throw new Error("toId: missing id");
  if (typeof value === "string") return value;
  if (value instanceof Types.ObjectId) return value.toHexString();
  return toId(value._id);
}

export function toIdOrNull(value: IdLike): string | null {
  return value === null || value === undefined ? null : toId(value);
}

export function toIso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

export function toIsoOrNull(value: Date | string | null | undefined): string | null {
  return value === null || value === undefined ? null : toIso(value);
}

export function isObjectIdString(value: unknown): value is string {
  return typeof value === "string" && /^[a-f0-9]{24}$/i.test(value) && Types.ObjectId.isValid(value);
}

export function toObjectId(value: string): Types.ObjectId {
  return new Types.ObjectId(value);
}
