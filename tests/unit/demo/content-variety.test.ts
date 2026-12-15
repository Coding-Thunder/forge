import { Types } from "mongoose";
import { describe, expect, it } from "vitest";
import { PLATFORM_SETTINGS_DEFAULTS } from "@/lib/domain/platform-settings";
import { buildSeedWorld, type SeedWorldInput } from "@/server/seed/build/assemble";
import { ASKS_FOR_EXPERIENCE, SETS_LIMITED_TERM } from "@/server/seed/build/market";
import { inClientVoice } from "@/server/seed/build/text";
import { lowerFirst, ROLE_SKILLS } from "@/server/seed/content";
import { REGIONS } from "@/server/seed/content/people";
import { PRODUCTION_WORLD_PROFILE } from "@/server/seed/production-world";
import { buildTaxonomy, type Taxonomy } from "@/server/seed/taxonomy";
import { DEFAULT_SEED_QUANTITIES } from "@/server/seed/types";
import type { World } from "@/server/seed/world";
import { TAXONOMY } from "@/server/taxonomy-data";

/**
 * How varied the writing of a full default seed is (docs/DEMO-DATA.md, "What
 * is generated"): open jobs almost never share a title, a portfolio title
 * appears at most three times and never twice in one portfolio, review
 * comments and headlines rarely repeat, and the variety never costs a title
 * that contradicts the job's experience level. Profiles agree with the role
 * they name, skill names read in lower case mid-sentence, and a job that
 * names a head count goes to a client of that size. Each job speaks in its
 * client's voice ("I" for a person hiring for themselves, "we" for a company),
 * lists parts of its template, and asks no experience of an entry-level
 * freelancer. Built without a database, from the
 * default quantities and seed (DEMO_SEED), for the development seed (with
 * showcase accounts) and for the production sample world.
 */

const DEFAULT_SEED = 20261211;
const ANCHOR = new Date("2026-12-01T06:30:00.000Z");

function objectIdFrom(text: string): Types.ObjectId {
  return new Types.ObjectId(Buffer.from(text.padStart(12, "0").slice(-12)));
}

function testTaxonomy(): Taxonomy {
  const categories = TAXONOMY.map((category, index) => ({ _id: objectIdFrom(`c${index}`), slug: category.slug, name: category.name }));
  const skills = TAXONOMY.flatMap((category, index) =>
    category.skills.map((skill, skillIndex) => ({
      _id: objectIdFrom(`s${index}-${skillIndex}`),
      slug: skill.slug,
      name: skill.name,
      category: objectIdFrom(`c${index}`),
    })),
  );
  return buildTaxonomy(categories, skills);
}

function fullWorld(overrides: Partial<SeedWorldInput>): World {
  return buildSeedWorld({
    seed: DEFAULT_SEED,
    batchId: "demo-seed-variety",
    anchor: ANCHOR,
    quantities: { ...DEFAULT_SEED_QUANTITIES },
    taxonomy: testTaxonomy(),
    pricing: PLATFORM_SETTINGS_DEFAULTS.pricing,
    taken: { emails: new Set(), usernames: new Set(), companyNames: new Set() },
    takenSlugs: new Set(),
    showcase: null,
    ...overrides,
  });
}

/** Each value used more than `limit` times, with its count (empty when none is). */
function overused(values: readonly string[], limit: number): string[] {
  const counts = new Map<string, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  return [...counts].filter(([, count]) => count > limit).map(([value, count]) => `${value} (${count})`);
}

/** True when a word of three or more letters (not a stop word) appears twice. */
function repeatsWord(text: string): boolean {
  const stop = new Set(["and", "the", "for", "with", "who", "from", "into", "that", "your", "their", "our"]);
  const seen = new Set<string>();
  for (const word of text.toLowerCase().match(/[a-z0-9]+/g) ?? []) {
    if (word.length < 3 || stop.has(word)) continue;
    if (seen.has(word)) return true;
    seen.add(word);
  }
  return false;
}

/** The opening paragraph of a job description: the excerpt on its card. */
function opening(description: string): string {
  return description.split("\n\n")[0] ?? "";
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

const WORLDS: readonly (readonly [string, () => World])[] = [
  ["the development seed", () => fullWorld({ showcase: { freelancer: objectIdFrom("showcase-f"), client: objectIdFrom("showcase-c") } })],
  ["the production sample world", () => fullWorld({ profile: PRODUCTION_WORLD_PROFILE })],
];

describe.each(WORLDS)("writing variety in %s", (_name, build) => {
  const world = build();

  it("is a full default seed", () => {
    expect(world.freelancers).toHaveLength(DEFAULT_SEED_QUANTITIES.freelancers);
    expect(world.jobs).toHaveLength(DEFAULT_SEED_QUANTITIES.jobs);
    expect(world.freelancers.flatMap((freelancer) => freelancer.portfolio)).toHaveLength(DEFAULT_SEED_QUANTITIES.portfolioProjects);
    expect(world.reviews).toHaveLength(DEFAULT_SEED_QUANTITIES.reviews);
    expect(world.jobs.filter((job) => job.status === "OPEN").length).toBeGreaterThan(400);
  });

  it("gives open jobs nearly all different titles, none used by more than two", () => {
    const titles = world.jobs.filter((job) => job.status === "OPEN").map((job) => job.title);
    expect(overused(titles, 2)).toEqual([]);
    expect(new Set(titles).size / titles.length).toBeGreaterThanOrEqual(0.98);
  });

  it("uses each title as its client wrote it, and never one that sets a limited term on long-term work", () => {
    const templateTitles = new Set(world.jobs.flatMap((job) => job.template.titles));
    expect(world.jobs.filter((job) => !templateTitles.has(job.title)).map((job) => job.title)).toEqual([]);
    expect(world.jobs.filter((job) => /\(ongoing\)$/.test(job.title)).map((job) => job.title)).toEqual([]);
    const contradicting = world.jobs.filter((job) => (job.engagement === "LONG_TERM" || job.duration === "MORE_THAN_SIX_MONTHS") && SETS_LIMITED_TERM.test(job.title));
    expect(contradicting.map((job) => `${job.duration}: ${job.title}`)).toEqual([]);
  });

  it("never gives a man the Sikh women's surname Kaur", () => {
    const men = new Set(Object.values(REGIONS).flatMap((pool) => pool.male));
    const people = [...world.freelancers, ...world.clients];
    expect(people.filter((person) => men.has(person.firstName) && person.fullName.endsWith(" Kaur")).map((person) => person.fullName)).toEqual([]);
  });

  it("uses a portfolio title at most three times, and never twice in one portfolio", () => {
    expect(overused(world.freelancers.flatMap((freelancer) => freelancer.portfolio.map((project) => project.title)), 3)).toEqual([]);
    const repeating = world.freelancers.filter((freelancer) => new Set(freelancer.portfolio.map((project) => project.title)).size < freelancer.portfolio.length);
    expect(repeating.map((freelancer) => freelancer.username)).toEqual([]);
  });

  it("uses a review comment at most three times", () => {
    expect(overused(world.reviews.map((review) => review.comment), 3)).toEqual([]);
  });

  it("uses a headline at most twice", () => {
    expect(overused(world.freelancers.map((freelancer) => freelancer.headline), 2)).toEqual([]);
  });

  it("fills every placeholder of a headline and bio, and never repeats a word in a headline", () => {
    expect(world.freelancers.filter((freelancer) => /\{\w+\}/.test(`${freelancer.headline}\n${freelancer.bio}`)).map((freelancer) => freelancer.headline)).toEqual([]);
    expect(world.freelancers.filter((freelancer) => repeatsWord(freelancer.headline)).map((freelancer) => freelancer.headline)).toEqual([]);
  });

  it("lists first a skill that fits the role each profile names", () => {
    const misfits = world.freelancers.flatMap((freelancer) => {
      const own = freelancer.profession ? ROLE_SKILLS.get(freelancer.category.slug)?.[freelancer.profession] : undefined;
      if (!own) return [];
      const top = freelancer.skills.slice(0, 3);
      return top.some((skill) => own.includes(skill.slug)) ? [] : [`${freelancer.profession}: ${top.map((skill) => skill.name).join(", ")}`];
    });
    expect(misfits).toEqual([]);
  });

  it("writes skill names mid-sentence in lower case unless they are names", () => {
    const lowered = [...new Set(world.freelancers.flatMap((freelancer) => freelancer.skills.map((skill) => skill.name)))].filter(
      (name) => lowerFirst(name) !== name,
    );
    const capitalised = world.freelancers.flatMap((freelancer) => {
      const text = `${freelancer.headline}\n${freelancer.bio}`;
      return lowered.filter((name) => new RegExp(`(?:[^.!?:\\n]\\s|\\()${escapeRegExp(name)}\\b`).test(text)).map((name) => `${name}: ${freelancer.headline}`);
    });
    expect(capitalised).toEqual([]);
  });

  it("gives a job that names a head count only to a client of that size", () => {
    const sizeOf = (people: number): string =>
      people <= 1 ? "SOLO" : people <= 10 ? "2_10" : people <= 50 ? "11_50" : people <= 200 ? "51_200" : people <= 1000 ? "201_1000" : "1000_PLUS";
    // "-person", employees and laptops always count the client's people; "people" only after have/to/of
    // ("We have 30 people", "grown to 40 people"), never in "enough work for 3 people" (the freelancers needed).
    const headCount = /\b(\d+)(?:-person| employees| laptops)\b|\b(?:have|to|of) (\d+) people\b/;
    const named = world.jobs.flatMap((job) => {
      const match = headCount.exec(`${job.title}\n${job.description}`);
      return match ? [{ job, size: sizeOf(Number(match[1] ?? match[2])) }] : [];
    });
    expect(named.length).toBeGreaterThan(0);
    expect(named.filter(({ job, size }) => job.client.companySize !== size).map(({ job }) => `${job.client.companySize}: ${job.title}`)).toEqual([]);
  });

  it("opens an open job with a paragraph at most four other open jobs share", () => {
    const openers = world.jobs.filter((job) => job.status === "OPEN").map((job) => opening(job.description));
    expect(overused(openers, 5)).toEqual([]);
    expect(new Set(openers).size / openers.length).toBeGreaterThanOrEqual(0.6);
  });

  it("never opens an entry-level job with a paragraph that asks for experience", () => {
    const contradicting = world.jobs.filter((job) => job.experienceLevel === "ENTRY" && /\b(experienced|expert|senior)\b/i.test(opening(job.description)));
    expect(contradicting.map((job) => `${job.title}: ${opening(job.description)}`)).toEqual([]);
  });

  it("writes each job in its client's voice: \"I\" for a person hiring for themselves, \"we\" for a company", () => {
    const misvoiced = world.jobs.flatMap((job) => {
      const solo = job.client.companySize === "SOLO";
      const heading = solo ? "What I'm looking for:" : "What we're looking for:";
      const paragraphs = job.description.split("\n\n");
      const at = paragraphs.findIndex((paragraph) => paragraph.startsWith(heading));
      if (at < 0) return [`${job.client.companySize} without "${heading}": ${job.title}`];
      // After the requirements come the line for several hires (if any) and the closing.
      return paragraphs.slice(at + 1).filter((paragraph) => !inClientVoice(paragraph, solo)).map((paragraph) => `${job.client.companySize}: ${paragraph}`);
    });
    expect(misvoiced).toEqual([]);
    const soloDescriptions = world.clients.filter((client) => client.companySize === "SOLO").map((client) => client.description);
    expect(soloDescriptions.length).toBeGreaterThan(0);
    expect(soloDescriptions.filter((description) => !inClientVoice(description, true))).toEqual([]);
  });

  it("lists parts of its template, and never asks an entry-level freelancer for experience", () => {
    const partOf = (part: readonly string[], whole: readonly string[]) => part.length > 0 && part.every((line) => whole.includes(line));
    const strays = world.jobs.filter(
      (job) => !partOf(job.scope, job.template.scope) || !partOf(job.deliverables, job.template.deliverables) || !partOf(job.requirements, job.template.requirements),
    );
    expect(strays.map((job) => job.title)).toEqual([]);
    const asking = world.jobs.filter((job) => job.experienceLevel === "ENTRY" && job.requirements.some((line) => ASKS_FOR_EXPERIENCE.test(line)));
    expect(asking.map((job) => `${job.title}: ${job.requirements.join("; ")}`)).toEqual([]);
  });

  it("gives open jobs from one template different work, deliverables and requirements", () => {
    // A template with short lists has few variants, so a popular one repeats; most open jobs still differ.
    const bodies = world.jobs.filter((job) => job.status === "OPEN").map((job) => [...job.scope, ...job.deliverables, ...job.requirements].join("\n"));
    expect(new Set(bodies).size / bodies.length).toBeGreaterThanOrEqual(0.75);
  });

  it("never asks an entry-level job for experience, or a job below expert level for a senior", () => {
    const contradicting = world.jobs.filter(
      (job) =>
        (job.experienceLevel === "ENTRY" && /\b(experienced|expert|senior)\b/i.test(job.title)) ||
        (job.experienceLevel !== "EXPERT" && /\bsenior\b/i.test(job.title)),
    );
    expect(contradicting.map((job) => `${job.experienceLevel}: ${job.title}`)).toEqual([]);
  });
});
