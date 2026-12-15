import "server-only";
import { PLATFORM_SETTINGS_DEFAULTS } from "@/lib/domain/platform-settings";
import { buildSeedWorld, type SeedWorldProfile } from "./build/assemble";
import { buildDocuments, DEMO_DOCUMENT_ORDER, documentCounts, type DemoDocuments } from "./build/documents";
import { DEMO_EMAIL_DOMAIN, type TakenIdentifiers } from "./build/people";
import { documentsDigest } from "./digest";
import type { Taxonomy } from "./taxonomy";
import type { SeedQuantities } from "./types";

/**
 * The world of the production marketplace seed (pure; production.ts writes
 * it). Owner decision 2026-12-15: FORGE launches with a populated marketplace
 * of labelled sample records, and never with fabricated verified identities,
 * payment records or earnings. So, unlike the development seed, the world has
 * no showcase accounts (no credential of any kind), no memberships, no
 * payment records (milestones stay UNPAID), no notifications, and no account
 * marked as verified. Every document carries `isDemo: true` and the batch id.
 */

/** The owner's quantities. No flag changes them; tests pass their own through production.ts's test options. */
export const PRODUCTION_SEED_QUANTITIES: Readonly<SeedQuantities> = Object.freeze({
  freelancers: 800,
  clients: 200,
  jobs: 1000,
  proposals: 4000,
  contracts: 500,
  reviews: 500,
  messages: 5000,
  portfolioProjects: 1000,
  notifications: 0,
});

/** Nothing financial: no memberships, no off-platform payment records. */
export const PRODUCTION_WORLD_PROFILE: Readonly<SeedWorldProfile> = Object.freeze({ memberships: false, offPlatformPaymentRecords: false });

export interface ProductionWorldInput {
  seed: number;
  batchId: string;
  anchor: Date;
  quantities: SeedQuantities;
  taxonomy: Taxonomy;
  taken: TakenIdentifiers;
  takenSlugs: Set<string>;
}

export interface ProductionWorld {
  documents: DemoDocuments;
  /** `documentsDigest(documents)`: equal for equal inputs, whatever the run. */
  digest: string;
  /** Documents per collection (every collection the seed writes, zeros included). */
  planned: Record<string, number>;
}

/** What the quantities promise, per collection. */
function promised(quantities: SeedQuantities): Record<string, number> {
  return {
    users: quantities.freelancers + quantities.clients,
    freelancerProfiles: quantities.freelancers,
    clientProfiles: quantities.clients,
    portfolioProjects: quantities.portfolioProjects,
    jobs: quantities.jobs,
    proposals: quantities.proposals,
    contracts: quantities.contracts,
    reviews: quantities.reviews,
    messages: quantities.messages,
    notifications: quantities.notifications,
    subscriptions: 0,
    transactions: 0,
  };
}

/** Every way the built documents break the production rules (none for a valid world). */
function productionWorldProblems(documents: DemoDocuments, batchId: string, quantities: SeedQuantities): string[] {
  const problems: string[] = [];
  const counts = documentCounts(documents);
  for (const [name, expected] of Object.entries(promised(quantities))) {
    if (counts[name] !== expected) problems.push(`${name}: built ${counts[name] ?? 0}, expected ${expected}`);
  }
  for (const name of DEMO_DOCUMENT_ORDER) {
    const unlabelled = documents[name].filter((document) => document.isDemo !== true || document.demoBatchId !== batchId).length;
    if (unlabelled > 0) problems.push(`${unlabelled} ${name} are not labelled with the batch`);
  }
  const suffix = `@${DEMO_EMAIL_DOMAIN}`;
  for (const user of documents.users) {
    const id = user._id.toHexString();
    if (user.authProviders.length > 0 || user.isShowcase) problems.push(`account ${id} could sign in`);
    if (user.emailVerified) problems.push(`account ${id} is marked as verified`);
    if (!user.email.endsWith(suffix)) problems.push(`account ${id} does not use ${suffix}`);
    if (user.subscription) problems.push(`account ${id} has a membership`);
  }
  for (const milestone of documents.milestones) {
    if (milestone.payment.status !== "UNPAID" || milestone.payment.transaction) problems.push(`milestone ${milestone._id.toHexString()} records a payment`);
  }
  for (const profile of documents.freelancerProfiles) {
    if (profile.education.length > 0 || profile.certifications.length > 0) {
      problems.push(`freelancer profile ${profile._id.toHexString()} lists education or certifications`);
    }
  }
  return problems;
}

/** Builds the production world and checks it against the production rules (throws when the builder broke one). */
export function buildProductionWorld(input: ProductionWorldInput): ProductionWorld {
  const world = buildSeedWorld({
    ...input,
    // Memberships are off, so prices are never read; the defaults satisfy the builder's input.
    pricing: PLATFORM_SETTINGS_DEFAULTS.pricing,
    showcase: null,
    profile: PRODUCTION_WORLD_PROFILE,
  });
  const { documents, existing } = buildDocuments(world, { markEmailsVerified: false, omitCredentials: true });
  const problems = productionWorldProblems(documents, input.batchId, input.quantities);
  if (existing.showcase.length > 0) problems.push("it has showcase accounts");
  if (problems.length > 0) throw new Error(`The production sample world breaks the production rules: ${problems.slice(0, 5).join("; ")}.`);
  return { documents, digest: documentsDigest(documents), planned: documentCounts(documents) };
}
