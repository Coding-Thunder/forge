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
