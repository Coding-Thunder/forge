import type { FieldPath, FieldValues, UseFormGetValues, UseFormSetError } from "react-hook-form";
import type { PublicError } from "@/server/errors";

/**
 * Form helpers shared by every React Hook Form + server action form
 * (docs/ARCHITECTURE.md §14). Isomorphic: no server-only imports.
 */

/** Where non-field server errors are stored: `form.formState.errors.root?.server`. */
export const SERVER_ERROR_KEY = "root.server" as const;

/** The membership page (§18): where MEMBERSHIP_REQUIRED errors send people. */
export const MEMBERSHIP_PAGE = "/membership";

export interface ActionErrorLink {
  label: string;
  href: string;
}

/**
 * The follow-up link for a failed action: MEMBERSHIP_REQUIRED (Payment
 * Shield, §18) → "About membership" on /membership (right whether checkout
 * is open or not), carrying `next` (the page
 * the person was on, when it is a plain same-site path) so they come back
 * after joining. Null for every other error.
 */
export function actionErrorLink(error: { code: string }, next?: string | null): ActionErrorLink | null {
  if (error.code !== "MEMBERSHIP_REQUIRED") return null;
  const safeNext = next && next.startsWith("/") && !next.startsWith("//") && !next.includes("\\") && !next.startsWith(MEMBERSHIP_PAGE) ? next : null;
  return { label: "About membership", href: safeNext ? `${MEMBERSHIP_PAGE}?next=${encodeURIComponent(safeNext)}` : MEMBERSHIP_PAGE };
}

/** Minimal form surface needed by `applyActionError` (a `useForm()` return value satisfies it). */
export interface ActionErrorTarget<TFieldValues extends FieldValues> {
  setError: UseFormSetError<TFieldValues>;
  getValues: UseFormGetValues<TFieldValues>;
}

export interface AppliedActionError {
  /** Field paths that received an error, in order. The first one is focused. */
  fields: string[];
  /** Messages that did not match a form field (shown as the form-level error). */
  unmatched: string[];
  /** One sentence suitable for a toast. */
  message: string;
}

/** Same shape as the server action wrapper's result (§14). */
export type ActionResultLike<T> = { ok: true; data: T; message?: string } | { ok: false; error: PublicError };

function hasPath(values: unknown, path: string): boolean {
  let current: unknown = values;
  for (const segment of path.split(".")) {
    if (current === null || typeof current !== "object" || !Object.hasOwn(current, segment)) return false;
    current = (current as Record<string, unknown>)[segment];
  }
  return true;
}

/**
 * Shows a failed action's error on the form.
 *
 * - Each `fieldErrors` entry whose path ("title", "milestones.0.amount") exists
 *   in the form values gets its first message as a field error; the first such
 *   field is focused.
 * - Messages for unknown paths, and errors without field errors (conflicts,
 *   plan limits, read-only, rate limits), go to `errors.root.server` so the
 *   form can show them with `<FormRootError />`.
 *
 * Returns what was applied plus a message for a toast.
 */
export function applyActionError<TFieldValues extends FieldValues>(
  form: ActionErrorTarget<TFieldValues>,
  error: PublicError,
  options: { focus?: boolean } = {},
): AppliedActionError {
  const focus = options.focus ?? true;
  const values = form.getValues();
  const fields: string[] = [];
  const unmatched: string[] = [];

  for (const [path, messages] of Object.entries(error.fieldErrors ?? {})) {
    const message = messages.find((candidate) => candidate.trim().length > 0);
    if (!message) continue;
    if (path && hasPath(values, path)) {
      form.setError(path as FieldPath<TFieldValues>, { type: "server", message }, { shouldFocus: focus && fields.length === 0 });
      fields.push(path);
    } else if (!unmatched.includes(message)) {
      unmatched.push(message);
    }
  }

  if (unmatched.length > 0) {
    form.setError(SERVER_ERROR_KEY, { type: error.code, message: unmatched.join(" ") });
  } else if (fields.length === 0) {
    form.setError(SERVER_ERROR_KEY, { type: error.code, message: error.message });
  }

  const message = fields.length === 0 && unmatched.length > 0 ? unmatched.join(" ") : error.message;
  return { fields, unmatched, message };
}

/** Paise → the rupee text a MoneyField shows: 125050 → "1250.50", 9900 → "99", null → "". */
export function rupeesInputFromMinor(minor: number | null | undefined): string {
  if (minor === null || minor === undefined || !Number.isFinite(minor)) return "";
  const rounded = Math.round(minor);
  return rounded % 100 === 0 ? String(rounded / 100) : (rounded / 100).toFixed(2);
}
