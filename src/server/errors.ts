/**
 * Typed application errors. Services throw these; the action wrapper and route
 * handlers translate them into safe responses. Never throw raw strings, and
 * never swallow errors: either handle them meaningfully or let them propagate.
 *
 * This module has no server-only imports so client code may import the
 * `ErrorCode` / `PublicError` types.
 */

export type ErrorCode =
  | "UNAUTHENTICATED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "VALIDATION"
  | "CONFLICT"
  | "RATE_LIMITED"
  | "PLAN_LIMIT"
  | "MEMBERSHIP_REQUIRED"
  | "READ_ONLY"
  | "DEMO_RESTRICTED"
  | "EMAIL_NOT_VERIFIED"
  | "PAYMENTS_NOT_CONFIGURED"
  | "PAYMENT_VERIFICATION_FAILED"
  | "DATABASE_UNAVAILABLE"
  | "INTERNAL";

export type FieldErrors = Record<string, string[]>;

export interface PublicError {
  code: ErrorCode;
  message: string;
  fieldErrors?: FieldErrors;
  retryAfterSec?: number;
}

export class AppError extends Error {
  readonly code: ErrorCode;
  readonly status: number;
  /** Whether `message` is safe to show to end users. */
  readonly expose: boolean;
  readonly fieldErrors?: FieldErrors;
  readonly retryAfterSec?: number;

  constructor(
    code: ErrorCode,
    message: string,
    options: {
      status?: number;
      expose?: boolean;
      fieldErrors?: FieldErrors;
      retryAfterSec?: number;
      cause?: unknown;
    } = {},
  ) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause });
    this.name = "AppError";
    this.code = code;
    this.status = options.status ?? 500;
    this.expose = options.expose ?? true;
    this.fieldErrors = options.fieldErrors;
    this.retryAfterSec = options.retryAfterSec;
  }
}

export class UnauthenticatedError extends AppError {
  constructor(message = "Please sign in to continue.") {
    super("UNAUTHENTICATED", message, { status: 401 });
    this.name = "UnauthenticatedError";
  }
}

export class ForbiddenError extends AppError {
  constructor(message = "You do not have permission to do that.") {
    super("FORBIDDEN", message, { status: 403 });
    this.name = "ForbiddenError";
  }
}

export class NotFoundError extends AppError {
  constructor(message = "Not found.") {
    super("NOT_FOUND", message, { status: 404 });
    this.name = "NotFoundError";
  }
}

export class ValidationError extends AppError {
  constructor(message = "Please check the highlighted fields.", fieldErrors?: FieldErrors) {
    super("VALIDATION", message, { status: 422, fieldErrors });
    this.name = "ValidationError";
  }
}

export class ConflictError extends AppError {
  constructor(message = "This conflicts with the current state. Refresh and try again.") {
    super("CONFLICT", message, { status: 409 });
    this.name = "ConflictError";
  }
}

export class RateLimitedError extends AppError {
  constructor(retryAfterSec: number, message = "Too many attempts. Please wait and try again.") {
    super("RATE_LIMITED", message, { status: 429, retryAfterSec });
    this.name = "RateLimitedError";
  }
}

export class PlanLimitError extends AppError {
  constructor(message: string) {
    super("PLAN_LIMIT", message, { status: 402 });
    this.name = "PlanLimitError";
  }
}

/** Raised for any mutation attempted inside an administrative support view. */
export class ReadOnlyError extends AppError {
  constructor(message = "Support view is read-only. End the support view to make changes.") {
    super("READ_ONLY", message, { status: 403 });
    this.name = "ReadOnlyError";
  }
}

/**
 * What a real member is told when they try to act on a seeded sample record
 * (docs/ARCHITECTURE.md §17): they can browse it but never apply to, hire,
 * message, invite, save, review or pay it.
 */
export const SAMPLE_RECORD_REFUSAL = "This is a sample that shows how FORGE works. You can browse it, but you can't act on it.";

/** Raised when a real account tries to interact with demo data (or vice versa). */
export class DemoRestrictedError extends AppError {
  constructor(message = SAMPLE_RECORD_REFUSAL) {
    super("DEMO_RESTRICTED", message, { status: 403 });
    this.name = "DemoRestrictedError";
  }
}

export class EmailNotVerifiedError extends AppError {
  constructor(message = "Verify your email address to do this.") {
    super("EMAIL_NOT_VERIFIED", message, { status: 403 });
    this.name = "EmailNotVerifiedError";
  }
}

export class PaymentsNotConfiguredError extends AppError {
  constructor(message = "Payments are not configured on this server yet.") {
    super("PAYMENTS_NOT_CONFIGURED", message, { status: 503 });
    this.name = "PaymentsNotConfiguredError";
  }
}

export class PaymentVerificationError extends AppError {
  constructor(message = "We could not verify this payment. You have not been charged twice; contact support if money left your account.") {
    super("PAYMENT_VERIFICATION_FAILED", message, { status: 400 });
    this.name = "PaymentVerificationError";
  }
}

/**
 * The Payment Shield (docs/ARCHITECTURE.md §18): a CLIENT or FREELANCER
 * without an active membership tried to use marketplace functionality.
 */
export class MembershipRequiredError extends AppError {
  constructor(message = "An active FORGE membership is required for this. See the membership page for details.") {
    super("MEMBERSHIP_REQUIRED", message, { status: 402 });
    this.name = "MembershipRequiredError";
  }
}

/**
 * Raised by the production-data guards (`@/server/db/safety`, `connectDB`):
 * an operation would have touched a production database, or a non-local or
 * unmarked database, where only the local development database is allowed.
 */
export class ProductionSafetyError extends AppError {
  constructor(message: string) {
    super("FORBIDDEN", message, { status: 403 });
    this.name = "ProductionSafetyError";
  }
}

export class DatabaseUnavailableError extends AppError {
  constructor(cause?: unknown) {
    super("DATABASE_UNAVAILABLE", "The service is temporarily unavailable. Please try again shortly.", {
      status: 503,
      cause,
    });
    this.name = "DatabaseUnavailableError";
  }
}

export function isAppError(error: unknown): error is AppError {
  return error instanceof AppError;
}

/**
 * Convert any thrown value into a client-safe error. Unknown errors become a
 * generic INTERNAL error; their details must be logged by the caller.
 */
export function toPublicError(error: unknown): PublicError {
  if (isAppError(error)) {
    return {
      code: error.code,
      message: error.expose ? error.message : "Something went wrong.",
      ...(error.fieldErrors ? { fieldErrors: error.fieldErrors } : {}),
      ...(error.retryAfterSec !== undefined ? { retryAfterSec: error.retryAfterSec } : {}),
    };
  }
  return { code: "INTERNAL", message: "Something went wrong. Please try again." };
}
