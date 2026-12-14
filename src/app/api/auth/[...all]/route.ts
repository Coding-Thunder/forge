import { toNextJsHandler } from "better-auth/next-js";
import { getAuth } from "@/server/auth/auth";

/**
 * Better Auth's HTTP endpoints (docs/ARCHITECTURE.md §10). Only the paths a
 * browser must reach directly are enabled (session, sign-out, email
 * verification links, password reset links); sign-in, sign-up and the other
 * mutations go through the server actions in src/server/actions/auth.ts.
 * The instance is created on the first request, never at build time.
 */
export const { GET, POST, PATCH, PUT, DELETE } = toNextJsHandler((request: Request) => getAuth().handler(request));
