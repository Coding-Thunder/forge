import type { DemoBatchKind, DemoBatchStatus } from "@/lib/domain/enums";

/**
 * Public types of the demo-data service (docs/ARCHITECTURE.md §22, F10).
 * Type-only module: safe to import from client components with `import type`.
 */

/** How many records an initial seed creates (docs/DEMO-DATA.md). */
export interface SeedQuantities {
  freelancers: number;
  clients: number;
  jobs: number;
  proposals: number;
  contracts: number;
  reviews: number;
  messages: number;
  portfolioProjects: number;
  notifications: number;
}

export const DEFAULT_SEED_QUANTITIES: Readonly<SeedQuantities> = Object.freeze({
  freelancers: 800,
  clients: 200,
  jobs: 1000,
  proposals: 4000,
  contracts: 500,
  reviews: 500,
  messages: 5000,
  portfolioProjects: 1000,
  notifications: 2000,
});

/** Progress of a running batch, reported while documents are written. */
export interface DemoProgress {
  stage: string;
  completed: number;
  total: number;
}

export interface SeedOptions extends Partial<SeedQuantities> {
  /** PRNG seed; defaults to `DEMO_SEED` (20261211). */
  seed?: number;
  /** Timestamps are relative to this moment; defaults to the batch start. */
  anchorDate?: Date;
  /** The admin who started the batch (demoMetadata.createdBy and the audit log). */
  actorId?: string;
  /**
   * Run a SEEDING batch prepared by `prepareDemoSeed` (the admin page runs it
   * in the background); the quantities, seed and anchor it recorded are used.
   */
  batchId?: string;
  onProgress?: (progress: DemoProgress) => void;
}

export interface GenerateOptions {
  jobs?: number;
  freelancers?: number;
  clients?: number;
  /** Base seed; defaults to the seed of the initial seed batch, then `DEMO_SEED`. The batch uses base + batch index. */
  seed?: number;
  anchorDate?: Date;
  actorId?: string;
  /** Run a SEEDING batch prepared by `prepareDemoGenerate`; the quantities, seed and anchor it recorded are used. */
  batchId?: string;
  onProgress?: (progress: DemoProgress) => void;
}

export interface ShowcaseAccountsReport {
  freelancerEmail: string;
  clientEmail: string;
}

export interface SeedReport {
  batchId: string;
  kind: DemoBatchKind;
  seed: number;
  anchorAt: string;
  durationMs: number;
  /** Documents created, by collection name. */
  counts: Record<string, number>;
  total: number;
  showcase: ShowcaseAccountsReport | null;
  /** Titles of the first jobs in generation order (used to compare runs). */
  sampleJobTitles: string[];
}

export interface ResetReport {
  /** Demo documents deleted, by collection name (plus Better Auth sessions and accounts). */
  counts: Record<string, number>;
  total: number;
  /** Real users' saved jobs that pointed at demo jobs. */
  realSavedJobsRemoved: number;
  /** Real users' notifications about demo records. */
  realNotificationsRemoved: number;
  /** Uploaded files owned by demo accounts. */
  filesRemoved: number;
  batchesReset: number;
  durationMs: number;
}

export interface IntegrityCheck {
  name: string;
  passed: boolean;
  details: string;
}

export interface IntegrityReport {
  ok: boolean;
  checkedAt: string;
  durationMs: number;
  /** Demo documents per collection at the time of the check. */
  counts: Record<string, number>;
  checks: IntegrityCheck[];
}

/** One batch row for the admin page. */
export interface DemoBatchDTO {
  batchId: string;
  kind: DemoBatchKind;
  status: DemoBatchStatus;
  seed: number;
  startedAt: string;
  finishedAt: string | null;
  total: number;
  counts: Record<string, number>;
  error: string | null;
  progress: DemoProgress | null;
  /** SEEDING without a heartbeat for a while: the process that ran it stopped. */
  stale: boolean;
  /** "PRODUCTION" for the batch of the production marketplace seed (`pnpm marketplace:seed-production`); null for development batches. */
  profile: "PRODUCTION" | null;
  /** Runs that claimed the batch (production seed only; 0 for development batches). */
  attempts: number;
}

export interface DemoDataOverview {
  /** Demo documents per collection right now. */
  counts: { collection: string; label: string; count: number }[];
  total: number;
  batches: DemoBatchDTO[];
  running: DemoBatchDTO | null;
  /** A COMPLETE initial seed exists, so seeding again needs a reset first. */
  seeded: boolean;
  /** The latest batch of the production marketplace seed that is seeding, complete or failed (null when there is none). */
  production: DemoBatchDTO | null;
  /** The two showcase accounts; `passwordSource` says whether DEMO_SHOWCASE_PASSWORD overrides the derived password. */
  showcase: { passwordSource: "OVERRIDE" | "DERIVED"; accounts: { role: "FREELANCER" | "CLIENT"; email: string; exists: boolean }[] };
}
