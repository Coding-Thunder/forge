import "server-only";
import type { Actor } from "@/server/auth/viewer";
import { DemoRestrictedError, SAMPLE_RECORD_REFUSAL } from "@/server/errors";

/**
 * Demo data interaction rule (docs/ARCHITECTURE.md §17): real accounts cannot
 * act on demo entities, and demo showcase accounts can act only on demo
 * entities. Reading is not restricted here; this guards mutations.
 */
export function assertSameDataRealm(actor: Actor, entity: { isDemo: boolean }): void {
  const entityIsDemo = entity.isDemo === true;
  if (actor.isDemo === entityIsDemo) return;
  if (entityIsDemo) throw new DemoRestrictedError(SAMPLE_RECORD_REFUSAL);
  throw new DemoRestrictedError("This is a sample account, so it can only act on samples.");
}

/**
 * Staff moderation of seeded records (§17): a real (non-demo) ADMIN or
 * SUPER_ADMIN may moderate sample records as well as real ones, so seeded
 * content can be taken down one record at a time, also on databases where
 * the demo data tools are off. Everyone else follows `assertSameDataRealm`.
 *
 * Only these paths use it: job moderation, review moderation, a member's
 * account status (suspend, ban, reactivate) and portfolio moderation. It is
 * never used for payments, refunds, withdrawals, memberships, disputes,
 * roles, sessions, sign-out or support view: those keep the realm rule.
 */
export function assertCanModerate(actor: Actor, entity: { isDemo: boolean }): void {
  if (!actor.isDemo && (actor.role === "ADMIN" || actor.role === "SUPER_ADMIN")) return;
  assertSameDataRealm(actor, entity);
}

/**
 * Every visitor signs in to the same two showcase accounts (§17), so a demo
 * account never puts new text on a public page: it can save and edit job
 * drafts but not publish one or change a listed job, its reviews carry a
 * star rating only, and its contracts keep their job's title (review cards on
 * profile pages show the contract title). Seeded text is the only demo text
 * the public sees.
 */
export const SAMPLE_ACCOUNT_REFUSALS = {
  publishJob: "This is a sample account that shows how FORGE works, so it can save job drafts but can't publish them. Create your own account to post a job.",
  editListedJob: "This is a sample account that shows how FORGE works, so it can edit job drafts but not a listed job.",
  reviewComment: "This is a sample account that shows how FORGE works, so its reviews carry a star rating only. Remove the comment to publish the rating.",
  contractTitle: "This is a sample account that shows how FORGE works, so a contract keeps its job's title.",
} as const;

export function assertNotSampleAccount(actor: Pick<Actor, "isDemo">, refusal: keyof typeof SAMPLE_ACCOUNT_REFUSALS): void {
  if (actor.isDemo) throw new DemoRestrictedError(SAMPLE_ACCOUNT_REFUSALS[refusal]);
}
