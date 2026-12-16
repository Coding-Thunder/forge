import "server-only";
import type { LastActiveBucket } from "./types";

/**
 * Pure helpers shared by the marketplace services (no database access), kept
 * apart so they can be unit-tested.
 */

/** Length of the card excerpt (§22: "first ~220 chars of the description"). */
export const EXCERPT_LENGTH = 220;
/** How much of the description the listing queries fetch to build the excerpt. */
export const EXCERPT_SOURCE_LENGTH = EXCERPT_LENGTH + 40;

/** A list item's marker at the start of a trimmed line: "- ", "• " or "* ". */
const LIST_MARKER = /^[-•*]\s+/;
/** Text that already ends in punctuation takes no extra mark when the next line runs on. */
const ENDS_IN_PUNCTUATION = /[.,;:!?]$/;

/**
 * Text on one line with its list markers dropped: items run on after their
 * lead line (a colon added when the lead has no closing mark), apart with
 * semicolons unless an item already ends in punctuation, and a list followed
 * by a new paragraph ends with a full stop ("Scope:\n- One\n- Two\n\nNext" →
 * "Scope: One; Two. Next"). A line right under an item continues it.
 */
function runOn(text: string): string {
  let out = "";
  let inList = false;
  let blank = false;
  for (const raw of text.split(/\r\n?|\n/)) {
    const line = raw.trim();
    if (!line) {
      blank = true;
      continue;
    }
    const marker = LIST_MARKER.exec(line);
    const content = marker ? line.slice(marker[0].length) : line;
    const punctuated = ENDS_IN_PUNCTUATION.test(out);
    if (!out) out = content;
    else if (marker && inList) out += punctuated ? ` ${content}` : `; ${content}`;
    else if (marker) out += punctuated ? ` ${content}` : `: ${content}`;
    else if (inList && blank && !/[.!?:;]$/.test(out)) out += `. ${content}`;
    else out += ` ${content}`;
    inList = marker ? true : inList && !blank;
    blank = false;
  }
  return out;
}

/**
 * The description as one line of at most `max` characters, list markers
 * dropped (`runOn`), cut at a word boundary and ended with an ellipsis when
 * shortened.
 */
export function excerptOf(text: string, max = EXCERPT_LENGTH): string {
  const flat = runOn(text).replace(/\s+/g, " ").trim();
  if (flat.length <= max) return flat;
  const cut = flat.slice(0, max);
  const lastSpace = cut.lastIndexOf(" ");
  const base = lastSpace >= max * 0.6 ? cut.slice(0, lastSpace) : cut;
  return `${base.replace(/[\s.,;:!?(\-–—]+$/u, "")}…`;
}

/** What members see as the client's name: the company when there is one, otherwise the person's name. */
export function clientDisplayName(companyName: string | null | undefined, fullName: string): string {
  const company = companyName?.trim();
  return company ? company : fullName;
}

/** A trimmed string, or null when empty. */
export function textOrNull(value: string | null | undefined): string | null {
  const text = value?.trim();
  return text ? text : null;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Coarse "last active" bucket for public profiles (exact times are not
 * shown): within a day, a week, a month, or earlier. Null when unknown.
 */
export function lastActiveBucket(lastActiveAt: Date | string | null | undefined, now: Date = new Date()): LastActiveBucket | null {
  if (!lastActiveAt) return null;
  const at = new Date(lastActiveAt).getTime();
  if (Number.isNaN(at)) return null;
  const age = Math.max(0, now.getTime() - at);
  if (age < DAY_MS) return "TODAY";
  if (age < 7 * DAY_MS) return "THIS_WEEK";
  if (age < 30 * DAY_MS) return "THIS_MONTH";
  return "EARLIER";
}

/** Reviews it takes for a rating to count at half weight in `weightedRating`. */
export const RATING_CONFIDENCE = 5;

/**
 * Confidence-weighted rating used to rank freelancers: the average pulled
 * towards zero while there are few reviews (5.0 from one review ranks below
 * 4.8 from forty). There is no paid boost (§18). The directory queries
 * compute the same formula in MongoDB.
 */
export function weightedRating(ratingAvg: number, ratingCount: number): number {
  if (ratingCount <= 0 || ratingAvg <= 0) return 0;
  return (ratingAvg * ratingCount) / (ratingCount + RATING_CONFIDENCE);
}

/** A file link the UI may render: the files API or an https URL (never other schemes). */
export function isSafeFileUrl(url: string): boolean {
  return url.startsWith("/api/files/") || /^https:\/\/[^\s]+$/i.test(url);
}

/**
 * An image the UI may show (avatars, logos, portfolio images): an https URL or
 * a path on this site (never protocol-relative or other schemes).
 */
export function safeImageUrl(url: string | null | undefined): string | null {
  if (typeof url !== "string" || url.length === 0) return null;
  if (/^https:\/\/[^\s]+$/i.test(url)) return url;
  return url.startsWith("/") && !url.startsWith("//") && !/\s/.test(url) ? url : null;
}

/** An external profile link the UI may render (http/https only). */
export function isSafeExternalUrl(url: string | null | undefined): url is string {
  return typeof url === "string" && /^https?:\/\/[^\s]+$/i.test(url);
}
