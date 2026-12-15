import { z } from "zod";
import { LIMITS } from "@/lib/domain/limits";
import {
  isReservedUsername,
  USERNAME_MAX_LENGTH,
  USERNAME_MIN_LENGTH,
  USERNAME_PATTERN,
} from "@/lib/domain/reserved-usernames";
import { DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE } from "@/lib/pagination";

/**
 * Zod building blocks shared by every domain's validation schemas (isomorphic:
 * forms validate with the same schemas the server re-checks).
 */

const OBJECT_ID_PATTERN = /^[a-f0-9]{24}$/i;

/** A MongoDB ObjectId as a 24-character hex string (normalised to lowercase). */
export const objectIdSchema = z
  .string()
  .trim()
  .regex(OBJECT_ID_PATTERN, "Invalid id.")
  .transform((value) => value.toLowerCase());

export function isObjectIdLike(value: unknown): value is string {
  return typeof value === "string" && OBJECT_ID_PATTERN.test(value);
}

/**
 * `?page=&pageSize=` with the same leniency as `parsePageParams`: missing or
 * malformed values fall back to page 1 / the default size; sizes are capped.
 */
export const pageParamsSchema = z.object({
  page: z.coerce.number().int().min(1).max(10_000).catch(1),
  pageSize: z.coerce
    .number()
    .int()
    .min(1)
    .catch(DEFAULT_PAGE_SIZE)
    .transform((value) => Math.min(value, MAX_PAGE_SIZE)),
});

/** Trimmed text between `min` and `max` characters. */
export function trimmedString(min: number, max: number) {
  return z
    .string()
    .trim()
    .min(min, min <= 1 ? "This field is required." : `Enter at least ${min} characters.`)
    .max(max, `Use at most ${max} characters.`);
}

/** Optional trimmed text: empty input becomes `null`. */
export function optionalTrimmedString(max: number) {
  return z
    .string()
    .trim()
    .max(max, `Use at most ${max} characters.`)
    .nullish()
    .transform((value) => (value ? value : null));
}

/** An absolute http(s) URL with a real domain name, at most 2048 characters. */
export const httpUrlSchema = z
  .string()
  .trim()
  .max(LIMITS.url.max, "This link is too long.")
  .pipe(z.httpUrl("Enter a full link starting with https://"));

/** Optional link: empty input becomes `null`. */
export const optionalHttpUrlSchema = z
  .string()
  .trim()
  .nullish()
  .transform((value) => (value ? value : null))
  .pipe(z.union([z.null(), httpUrlSchema]));

/** Trimmed, lowercased email address. */
export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(LIMITS.email.max, "This email address is too long.")
  .pipe(z.email("Enter a valid email address."));

/**
 * True for an address on the reserved ".invalid" top-level domain (RFC 2606).
 * Sample accounts use it (§17), and it can never receive mail.
 */
export function isReservedInvalidEmail(value: string): boolean {
  const domain = value.slice(value.lastIndexOf("@") + 1).trim().toLowerCase();
  return domain === "invalid" || domain.endsWith(".invalid");
}

/** An email address for a real account: one that can receive mail, never the sample accounts' ".invalid" domain. */
export const deliverableEmailSchema = emailSchema.refine((value) => !isReservedInvalidEmail(value), "Use an email address that can receive mail.");

/** Lowercased username that matches the format rules and is not reserved. */
export const usernameSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(USERNAME_MIN_LENGTH, `Use at least ${USERNAME_MIN_LENGTH} characters.`)
  .max(USERNAME_MAX_LENGTH, `Use at most ${USERNAME_MAX_LENGTH} characters.`)
  .regex(USERNAME_PATTERN, "Use letters, numbers, - or _, starting and ending with a letter or number.")
  .refine((value) => !isReservedUsername(value), "This username is reserved. Choose another.");

/**
 * Zod issues as field errors keyed by dotted path ("pricing.monthly"), the
 * shape `ValidationError` and the form helpers use. Issues without a path go
 * under "root" (react-hook-form's key for form-level errors). At most one
 * message per field (the first).
 */
export function zodFieldErrors(error: z.ZodError): Record<string, string[]> {
  const fieldErrors: Record<string, string[]> = {};
  for (const issue of error.issues) {
    const key = issue.path.length > 0 ? issue.path.map(String).join(".") : "root";
    fieldErrors[key] ??= [issue.message];
  }
  return fieldErrors;
}

// Search params -------------------------------------------------------------

export type SearchParamValue = string | string[] | undefined;
export type SearchParamsRecord = Record<string, SearchParamValue>;

/** First value of a (possibly repeated) search param. */
export function firstSearchParam(value: SearchParamValue): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

/** Trimmed text param, cut to `max` characters; empty → undefined. */
export function searchParamText(value: SearchParamValue, max = 200): string | undefined {
  const text = firstSearchParam(value)?.trim().slice(0, max);
  return text ? text : undefined;
}

/** List param from repeated keys and/or comma-separated values, de-duplicated. */
export function searchParamList(value: SearchParamValue, maxItems = 20): string[] {
  const raw = Array.isArray(value) ? value : value === undefined ? [] : [value];
  const items = raw
    .flatMap((entry) => entry.split(","))
    .map((entry) => entry.trim())
    .filter(Boolean);
  return [...new Set(items)].slice(0, maxItems);
}

/** Integer param within [min, max]; anything else → undefined. */
export function searchParamInt(
  value: SearchParamValue,
  bounds: { min?: number; max?: number } = {},
): number | undefined {
  const text = firstSearchParam(value)?.trim();
  if (!text || !/^-?\d+$/.test(text)) return undefined;
  const parsed = Number(text);
  if (!Number.isSafeInteger(parsed)) return undefined;
  if (bounds.min !== undefined && parsed < bounds.min) return undefined;
  if (bounds.max !== undefined && parsed > bounds.max) return undefined;
  return parsed;
}

/** One of `allowed` (exact match), else undefined. */
export function searchParamEnum<T extends string>(value: SearchParamValue, allowed: readonly T[]): T | undefined {
  const text = firstSearchParam(value)?.trim();
  return allowed.find((option) => option === text);
}

/** "1", "true", "yes", "on" → true; "0", "false", "no", "off" → false; else undefined. */
export function searchParamBoolean(value: SearchParamValue): boolean | undefined {
  const text = firstSearchParam(value)?.trim().toLowerCase();
  if (text === "1" || text === "true" || text === "yes" || text === "on") return true;
  if (text === "0" || text === "false" || text === "no" || text === "off") return false;
  return undefined;
}

/** ObjectId param, else undefined. */
export function searchParamObjectId(value: SearchParamValue): string | undefined {
  const text = firstSearchParam(value)?.trim();
  return text && OBJECT_ID_PATTERN.test(text) ? text.toLowerCase() : undefined;
}
