import "server-only";
import { unstable_rethrow } from "next/navigation";
import type { z } from "zod";
import type { Permission, Role } from "@/server/auth/rbac";
import { getViewer, requireActor, type Actor, type MembershipRequirement, type Viewer } from "@/server/auth/viewer";
import {
  ConflictError,
  DatabaseUnavailableError,
  isAppError,
  toPublicError,
  ValidationError,
  type FieldErrors,
  type PublicError,
} from "@/server/errors";
import { logger } from "@/server/logger";
import { assertRateLimit, type RateLimitRule } from "@/server/security/rate-limit";
import { getRequestIp } from "@/server/security/ip";
import { isDatabaseConnectivityError, isDuplicateKeyError } from "./errors";

/**
 * Server action wrapper (docs/ARCHITECTURE.md §14).
 *
 * Every action: parse the input with the shared Zod schema (issues become a
 * ValidationError keyed by dotted field path, "root" for form-level issues),
 * authorize (`requireActor`, including the Payment Shield: membership is
 * required unless the action passes `membership: "exempt"`, §18),
 * rate-limit, run the handler, and return a serializable
 * `ActionResult`. AppErrors become `{ ok: false, error }`; anything else is
 * logged and returned as a generic INTERNAL error. Next.js control flow
 * (`redirect()`, `notFound()`) is rethrown untouched.
 *
 * Usage in a "use server" module:
 *
 *   export const submitProposalAction = createAction({
 *     name: "proposals.submit",
 *     schema: submitProposalSchema,
 *     roles: ["FREELANCER"],
 *     requireVerifiedEmail: true,
 *     rateLimit: { limit: 20, windowSec: 3600 },
 *     handler: async (input, { actor }) => submitProposal(actor, input),
 *   });
 */

export type ActionResult<T> = { ok: true; data: T; message?: string } | { ok: false; error: PublicError };

type SuccessMessage<T> = string | ((data: T) => string | undefined);

export interface ActionConfig<S extends z.ZodType, T> {
  /** For logs and rate-limit keys, e.g. "proposals.submit". */
  name: string;
  schema: S;
  /** Default: any signed-in role. */
  roles?: Role[];
  permission?: Permission;
  requireVerifiedEmail?: boolean;
  allowIncompleteOnboarding?: boolean;
  /** Payment Shield (§18). Default "required"; only allowlisted actions pass "exempt". */
  membership?: MembershipRequirement;
  /** Keyed by actor id + action name. */
  rateLimit?: RateLimitRule;
  /** Optional success message returned as `message`. */
  successMessage?: SuccessMessage<T>;
  handler: (input: z.infer<S>, ctx: { actor: Actor }) => Promise<T>;
}

export interface PublicActionConfig<S extends z.ZodType, T> {
  name: string;
  schema: S;
  /** Keyed by client IP + action name. */
  rateLimit: RateLimitRule;
  successMessage?: SuccessMessage<T>;
  handler: (input: z.infer<S>, ctx: { viewer: Viewer | null; ip: string | null }) => Promise<T>;
}

/** Zod issues → field errors keyed by dotted path ("items.0.name"); form-level issues use "root". */
export function zodIssuesToFieldErrors(issues: z.ZodError["issues"]): FieldErrors {
  const fieldErrors: FieldErrors = {};
  for (const issue of issues) {
    const key = issue.path.length > 0 ? issue.path.map((part) => String(part)).join(".") : "root";
    const messages = (fieldErrors[key] ??= []);
    if (!messages.includes(issue.message)) messages.push(issue.message);
  }
  return fieldErrors;
}

export async function parseActionInput<S extends z.ZodType>(schema: S, input: unknown): Promise<z.infer<S>> {
  const result = await schema.safeParseAsync(input);
  if (!result.success) throw new ValidationError(undefined, zodIssuesToFieldErrors(result.error.issues));
  return result.data;
}

/** Converts a thrown value into a failed ActionResult (rethrowing Next.js control flow). */
export function actionFailure(name: string, error: unknown): { ok: false; error: PublicError } {
  unstable_rethrow(error);
  if (isAppError(error)) {
    if (error.status >= 500) logger.error("action.failed", { action: name, code: error.code, error });
    return { ok: false, error: toPublicError(error) };
  }
  if (isDuplicateKeyError(error)) {
    logger.warn("action.duplicate_key", { action: name, error });
    return { ok: false, error: toPublicError(new ConflictError("This already exists or was just changed. Refresh and try again.")) };
  }
  if (isDatabaseConnectivityError(error)) {
    logger.error("action.database_unavailable", { action: name, error });
    return { ok: false, error: toPublicError(new DatabaseUnavailableError(error)) };
  }
  logger.error("action.unexpected_error", { action: name, error });
  return { ok: false, error: toPublicError(error) };
}

function success<T>(data: T, message: SuccessMessage<T> | undefined): ActionResult<T> {
  const text = typeof message === "function" ? message(data) : message;
  return text ? { ok: true, data, message: text } : { ok: true, data };
}

/** An action for signed-in users (see the module comment). */
export function createAction<S extends z.ZodType, T>(config: ActionConfig<S, T>): (input: z.input<S>) => Promise<ActionResult<T>> {
  return async (input: z.input<S>): Promise<ActionResult<T>> => {
    try {
      const parsed = await parseActionInput(config.schema, input);
      const actor = await requireActor({
        roles: config.roles,
        permission: config.permission,
        requireVerifiedEmail: config.requireVerifiedEmail,
        allowIncompleteOnboarding: config.allowIncompleteOnboarding,
        membership: config.membership,
      });
      if (config.rateLimit) await assertRateLimit(`action:${config.name}:user:${actor.id}`, config.rateLimit);
      const data = await config.handler(parsed, { actor });
      return success(data, config.successMessage);
    } catch (error) {
      return actionFailure(config.name, error);
    }
  };
}

/** An action anyone may call (sign-in, sign-up, contact form), rate-limited by client IP. */
export function createPublicAction<S extends z.ZodType, T>(
  config: PublicActionConfig<S, T>,
): (input: z.input<S>) => Promise<ActionResult<T>> {
  return async (input: z.input<S>): Promise<ActionResult<T>> => {
    try {
      const parsed = await parseActionInput(config.schema, input);
      const ip = await getRequestIp();
      await assertRateLimit(`public:${config.name}:ip:${ip ?? "unknown"}`, config.rateLimit);
      const viewer = await getViewer();
      const data = await config.handler(parsed, { viewer, ip });
      return success(data, config.successMessage);
    } catch (error) {
      return actionFailure(config.name, error);
    }
  };
}
