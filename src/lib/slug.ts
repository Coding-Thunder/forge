/**
 * URL slugs (isomorphic).
 *
 * - `slugify("Senior React & Node.js developer")` → "senior-react-and-node-js-developer"
 * - `uniqueSlug(title)` appends a 6-character base36 suffix
 *   ("senior-react-developer-k3x9q2"), so slugs stay unique without a lookup.
 *   Pass `suffix` to make it deterministic (seeded demo data, tests).
 */

export const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const SLUG_SUFFIX_LENGTH = 6;
/** Maximum length of the readable part before the suffix. */
export const SLUG_BASE_MAX_LENGTH = 80;

const BASE36 = "0123456789abcdefghijklmnopqrstuvwxyz";

export function slugify(text: string, maxLength = SLUG_BASE_MAX_LENGTH): string {
  const slug = text
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  if (slug.length <= maxLength) return slug;
  const cut = slug.slice(0, maxLength);
  const lastDash = cut.lastIndexOf("-");
  // Prefer cutting at a word boundary when one exists in the second half.
  return (lastDash > maxLength / 2 ? cut.slice(0, lastDash) : cut).replace(/-+$/g, "");
}

/** Random base36 string from the platform CSPRNG (Node 19+ and browsers). */
export function randomSlugSuffix(length = SLUG_SUFFIX_LENGTH): string {
  const bytes = new Uint8Array(length);
  let out = "";
  while (out.length < length) {
    globalThis.crypto.getRandomValues(bytes);
    for (const byte of bytes) {
      // 252 = 7 × 36: rejecting larger bytes keeps every character equally likely.
      if (byte < 252 && out.length < length) out += BASE36[byte % 36];
    }
  }
  return out;
}

export function isValidSlug(value: string): boolean {
  return SLUG_PATTERN.test(value);
}

/**
 * Slug for a new record: slugified text plus "-" plus a 6-character suffix.
 * Falls back to "item" when the text has no usable characters.
 */
export function uniqueSlug(text: string, suffix: string = randomSlugSuffix()): string {
  const normalizedSuffix = slugify(suffix, SLUG_SUFFIX_LENGTH * 2) || randomSlugSuffix();
  return `${slugify(text) || "item"}-${normalizedSuffix}`;
}
