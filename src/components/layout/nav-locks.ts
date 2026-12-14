import "server-only";
import type { ClientMembership } from "@/components/layout/client-viewer";
import { isMembershipExemptPath } from "@/server/access/policy";

/**
 * Server half of the nav locks (§18). Client components may not import the
 * route policy, so shells (server components) compute the locked paths here
 * and pass them down as plain strings.
 */

/**
 * The member-only paths among `paths` that `viewer` cannot open yet: empty
 * for members, staff and demo accounts; every member-only path for signed-in
 * viewers without access and for signed-out visitors (null).
 */
export function lockedNavPaths(viewer: { membership: Pick<ClientMembership, "hasAccess"> } | null, paths: Iterable<string>): string[] {
  if (viewer?.membership.hasAccess) return [];
  return [...new Set(paths)].filter((path) => !isMembershipExemptPath(path));
}
