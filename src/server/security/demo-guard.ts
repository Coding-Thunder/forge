import "server-only";
import type { Actor } from "@/server/auth/viewer";
import { DemoRestrictedError } from "@/server/errors";

/**
 * Demo data interaction rule (docs/ARCHITECTURE.md §17): real accounts cannot
 * act on demo entities, and demo showcase accounts can act only on demo
 * entities. Reading is not restricted here; this guards mutations.
 */
export function assertSameDataRealm(actor: Actor, entity: { isDemo: boolean }): void {
  const entityIsDemo = entity.isDemo === true;
  if (actor.isDemo === entityIsDemo) return;
  if (entityIsDemo) {
    throw new DemoRestrictedError("This is a sample from FORGE's simulated marketplace. It can be browsed but not acted on.");
  }
  throw new DemoRestrictedError("Demo accounts can only interact with samples in FORGE's simulated marketplace.");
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
  publishJob: "This is a sample account in FORGE's simulated marketplace, so it can save job drafts but can't publish them. Create your own account to post a job.",
  editListedJob: "This is a sample account in FORGE's simulated marketplace, so it can edit job drafts but not a listed job.",
  reviewComment: "This is a sample account in FORGE's simulated marketplace, so its reviews carry a star rating only. Remove the comment to publish the rating.",
  contractTitle: "This is a sample account in FORGE's simulated marketplace, so a contract keeps its job's title.",
} as const;

export function assertNotSampleAccount(actor: Pick<Actor, "isDemo">, refusal: keyof typeof SAMPLE_ACCOUNT_REFUSALS): void {
  if (actor.isDemo) throw new DemoRestrictedError(SAMPLE_ACCOUNT_REFUSALS[refusal]);
}
