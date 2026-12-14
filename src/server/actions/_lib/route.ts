import "server-only";
import { NextResponse } from "next/server";
import { unstable_rethrow } from "next/navigation";
import { DatabaseUnavailableError, isAppError, toPublicError, type PublicError } from "@/server/errors";
import { logger } from "@/server/logger";
import { isDatabaseConnectivityError } from "./errors";

/**
 * Error responses for route handlers (docs/ARCHITECTURE.md §14): the body is
 * `{ error: PublicError }` with the AppError's HTTP status. Unknown errors are
 * logged and answered with a generic 500. Next.js control flow is rethrown.
 */

export type RouteErrorBody = { error: PublicError };

export function routeErrorResponse(event: string, error: unknown): NextResponse<RouteErrorBody> {
  unstable_rethrow(error);
  let appError = isAppError(error) ? error : null;
  if (!appError && isDatabaseConnectivityError(error)) {
    appError = new DatabaseUnavailableError(error);
  }
  const status = appError?.status ?? 500;
  if (!appError || status >= 500) logger.error(event, { error });
  const headers: Record<string, string> = { "Cache-Control": "no-store" };
  if (appError?.retryAfterSec !== undefined) headers["Retry-After"] = String(appError.retryAfterSec);
  return NextResponse.json({ error: toPublicError(appError ?? error) }, { status, headers });
}
