import "server-only";
import type { Random } from "./random";

/**
 * Keeps the demo writing from repeating, so a full marketplace reads as if
 * many different people wrote it (docs/DEMO-DATA.md, "What is generated").
 * One `WritingUsage` per world build records the titles, job openings,
 * headlines and review comments used so far; each picker then prefers a variant nobody in
 * the batch has used yet.
 *
 * `pickLeastUsed` makes exactly one random draw, as `Random.pick` does, so
 * choosing by usage never moves the rest of a random stream (and so the rest
 * of the world).
 */

/** How often each text has been used so far. */
export class UsageCount {
  private readonly counts = new Map<string, number>();

  of(text: string): number {
    return this.counts.get(text) ?? 0;
  }

  add(text: string): void {
    this.counts.set(text, this.of(text) + 1);
  }
}

/** What one batch has used so far: created once per world build and shared by every builder in it. */
export interface WritingUsage {
  /** Job titles without the "(ongoing)" suffix, over every job of the batch. */
  jobTitles: UsageCount;
  /** The same, over OPEN jobs only (the listings members browse). */
  openJobTitles: UsageCount;
  /** Opening paragraphs of job descriptions (the excerpt on every job card), over every job of the batch. */
  jobSummaries: UsageCount;
  /** The same, over OPEN jobs only. */
  openJobSummaries: UsageCount;
  headlines: UsageCount;
  portfolioTitles: UsageCount;
  /** Review comments before names are filled in. */
  reviewComments: UsageCount;
  /** The sentences review comments are made of, so each one is spread over many reviews. */
  reviewSentences: UsageCount;
}

export function newWritingUsage(): WritingUsage {
  return {
    jobTitles: new UsageCount(),
    openJobTitles: new UsageCount(),
    jobSummaries: new UsageCount(),
    openJobSummaries: new UsageCount(),
    headlines: new UsageCount(),
    portfolioTitles: new UsageCount(),
    reviewComments: new UsageCount(),
    reviewSentences: new UsageCount(),
  };
}

/**
 * One of the candidates with the lowest score (for example the fewest uses),
 * chosen among them with a single draw. Throws on an empty list, like
 * `Random.pick`.
 */
export function pickLeastUsed<T>(rng: Random, candidates: readonly T[], score: (candidate: T) => number): T {
  if (candidates.length === 0) throw new Error("pickLeastUsed: empty list");
  const roll = rng.next();
  let lowest = Number.POSITIVE_INFINITY;
  let pool: T[] = [];
  for (const candidate of candidates) {
    const value = score(candidate);
    if (value < lowest) {
      lowest = value;
      pool = [candidate];
    } else if (value === lowest) {
      pool.push(candidate);
    }
  }
  return pool[Math.floor(roll * pool.length)] as T;
}
