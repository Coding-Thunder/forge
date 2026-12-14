import { toNextJsHandler } from "better-auth/next-js";
import { routeErrorResponse } from "@/server/actions/_lib/route";
import { getAuth, type ForgeAuth } from "@/server/auth/auth";
import { connectDB } from "@/server/db/connect";

/**
 * Better Auth's HTTP endpoints (docs/ARCHITECTURE.md §10). Only the paths a
 * browser must reach directly are enabled (session, sign-out, email
 * verification links, password reset links); sign-in, sign-up and the other
 * mutations go through the server actions in src/server/actions/auth.ts.
 * The instance is created on the first request, never at build time.
 *
 * Production-data safety (§27): `getAuth()` hands out Better Auth only after
 * its own MongoDB client passed the loopback rule and the production-marker
 * check, so a refused database is refused before Better Auth reads or writes
 * anything (its rate limiter writes on every request). `connectDB()` applies
 * the same rules to the Mongoose connection the auth hooks use.
 */
async function handle(request: Request): Promise<Response> {
  let auth: ForgeAuth;
  try {
    await connectDB();
    auth = await getAuth();
  } catch (error) {
    return routeErrorResponse("auth.database_refused", error);
  }
  return auth.handler(request);
}

export const { GET, POST, PATCH, PUT, DELETE } = toNextJsHandler(handle);
