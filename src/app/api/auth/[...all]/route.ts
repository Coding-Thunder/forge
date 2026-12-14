import { toNextJsHandler } from "better-auth/next-js";
import { routeErrorResponse } from "@/server/actions/_lib/route";
import { getAuth } from "@/server/auth/auth";
import { connectDB } from "@/server/db/connect";

/**
 * Better Auth's HTTP endpoints (docs/ARCHITECTURE.md §10). Only the paths a
 * browser must reach directly are enabled (session, sign-out, email
 * verification links, password reset links); sign-in, sign-up and the other
 * mutations go through the server actions in src/server/actions/auth.ts.
 * The instance is created on the first request, never at build time.
 *
 * Production-data safety (§27): Better Auth uses its own MongoDB client,
 * which checks only that the database is local. `connectDB()` runs first so
 * the same database also passes the production-marker check before Better
 * Auth reads or writes anything (its rate limiter writes on every request).
 */
async function handle(request: Request): Promise<Response> {
  try {
    await connectDB();
  } catch (error) {
    return routeErrorResponse("auth.database_refused", error);
  }
  return getAuth().handler(request);
}

export const { GET, POST, PATCH, PUT, DELETE } = toNextJsHandler(handle);
