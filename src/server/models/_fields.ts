import "server-only";
import { Schema } from "mongoose";
import { LIMITS } from "@/lib/domain/limits";
import { MAX_AMOUNT_MINOR } from "@/lib/money";

/**
 * Reusable Mongoose validators and field definitions for the model files.
 * Zod at the boundary is the first line of defence; these keep stored data
 * valid even when a service forgets a check.
 */

/** Whole numbers only (counts, paise). `null`/`undefined` pass (use `required`). */
export const wholeNumber = {
  validator: (value: unknown) => value === null || value === undefined || Number.isInteger(value),
  message: "{PATH} must be a whole number",
};

/** Array length at most `max`. */
export function maxItems(max: number) {
  return {
    validator: (value: unknown) => !Array.isArray(value) || value.length <= max,
    message: `{PATH} can have at most ${max} items`,
  };
}

/** Array length between `min` and `max` (inclusive). */
export function itemCount(min: number, max: number) {
  return {
    validator: (value: unknown) => Array.isArray(value) && value.length >= min && value.length <= max,
    message: `{PATH} must have between ${min} and ${max} items`,
  };
}

/** Integer paise, 0 ≤ amount ≤ MAX_AMOUNT_MINOR. */
export function moneyField(options: { required?: boolean; default?: number } = {}) {
  return {
    type: Number,
    required: options.required ?? true,
    min: 0,
    max: MAX_AMOUNT_MINOR,
    validate: wholeNumber,
    ...(options.default === undefined ? {} : { default: options.default }),
  };
}

/** Non-negative whole-number counter that starts at 0. */
export function counterField() {
  return { type: Number, default: 0, min: 0, validate: wholeNumber };
}

/** Optional reference to another model (stored as `null` when unset). */
export function optionalRef(ref: string) {
  return { type: Schema.Types.ObjectId, ref, default: null };
}

/** Required reference to another model. */
export function requiredRef(ref: string) {
  return { type: Schema.Types.ObjectId, ref, required: true };
}

/** Average rating 0–5 (0 means "no ratings yet"). */
export function ratingAverageField() {
  return { type: Number, default: 0, min: 0, max: 5 };
}

/** City (optional) and country, as stored on profiles. */
export interface LocationAttrs {
  city?: string | null;
  country: string;
}

export function locationFields() {
  return {
    city: { type: String, default: null, trim: true, maxlength: LIMITS.location.cityMax },
    country: { type: String, default: "", trim: true, maxlength: LIMITS.location.countryMax },
  };
}

/** Optional absolute URL (http/https), stored as `null` when unset. */
export function optionalUrlField() {
  return {
    type: String,
    default: null,
    trim: true,
    maxlength: LIMITS.url.max,
    match: /^https?:\/\/\S+$/i,
  };
}
