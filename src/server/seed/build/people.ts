import "server-only";
import type { CompanySize, ExperienceLevel, LanguageProficiency } from "@/lib/domain/enums";
import { LIMITS } from "@/lib/domain/limits";
import { isReservedUsername, isValidUsernameFormat } from "@/lib/domain/reserved-usernames";
import { usernameBase } from "@/server/auth/username";
import { BIO_APPROACH, BIO_AVAILABILITY } from "../content/catalog";
import { portfolioClients } from "../content/clients";
import {
  CLIENT_DESCRIPTION_CLOSERS,
  COMPANY_NAME_STEMS,
  COMPANY_SIZE_WEIGHTS,
  INDUSTRIES,
  SOLO_DESCRIPTIONS,
  type IndustryProfile,
} from "../content/companies";
import {
  CLIENT_REGION_WEIGHTS,
  FREELANCER_REGION_WEIGHTS,
  INDIAN_DIASPORA_PLACES,
  REGIONS,
  SCHOOLS,
  isBlockedName,
  type RegionKey,
} from "../content/people";
import type { PortfolioTemplate } from "../content";
import type { Random } from "../random";
import type { Taxonomy, TaxonomyCategory, TaxonomySkill } from "../taxonomy";
import { addDays, addMs, between, daysBefore, HOUR_MS, MINUTE_MS } from "../time";
import { pickLeastUsed, type UsageCount, type WritingUsage } from "../variety";
import type { WorldClient, WorldFreelancer, WorldPortfolio } from "../world";
import { asciiLetters, fillTemplate, yearsText } from "./text";

/**
 * Demo people: clients with invented companies, freelancers with profiles
 * that fit their category and experience, and their portfolio projects.
 */

export const DEMO_EMAIL_DOMAIN = "demo.forge.invalid";

/** Emails and usernames already used (this batch and the database). */
export interface TakenIdentifiers {
  emails: Set<string>;
  usernames: Set<string>;
  companyNames: Set<string>;
}

export interface PeopleContext {
  rng: Random;
  taxonomy: Taxonomy;
  anchor: Date;
  taken: TakenIdentifiers;
  /** "seed": accounts up to a year old; "generate": newer accounts. */
  ages: "seed" | "generate";
  /** The batch's writing so far, so headlines and portfolio titles rarely repeat (one per world build). */
  usage: WritingUsage;
}

export interface Identity {
  fullName: string;
  firstName: string;
  lastName: string;
  region: RegionKey;
  city: string;
  country: string;
}

const EXPERIENCE_WEIGHTS: readonly (readonly [ExperienceLevel, number])[] = [
  ["ENTRY", 25],
  ["INTERMEDIATE", 45],
  ["EXPERT", 30],
];

const YEARS_BY_LEVEL: Record<ExperienceLevel, readonly [number, number]> = {
  ENTRY: [1, 2],
  INTERMEDIATE: [3, 7],
  EXPERT: [8, 20],
};

const PORTFOLIO_WEIGHT_BY_LEVEL: Record<ExperienceLevel, number> = { ENTRY: 0.7, INTERMEDIATE: 1.2, EXPERT: 1.6 };

const MAX_PORTFOLIO_PER_FREELANCER = 6;
const PROFILE_SKILLS_MAX = 20;

function identity(rng: Random, region: RegionKey, usedNames: Set<string>, allowDiaspora: boolean): Identity {
  const pool = REGIONS[region];
  let firstName = "";
  let lastName = "";
  for (let attempt = 0; attempt < 12; attempt += 1) {
    firstName = rng.pick(rng.chance(0.5) ? pool.female : pool.male);
    lastName = rng.pick(pool.last);
    const fullName = `${firstName} ${lastName}`;
    if (!isBlockedName(fullName) && (!usedNames.has(fullName) || attempt >= 8)) break;
  }
  const fullName = `${firstName} ${lastName}`;
  usedNames.add(fullName);
  const [city, country] =
    region === "india" && allowDiaspora && rng.chance(0.08) ? rng.pick(INDIAN_DIASPORA_PLACES) : rng.pick(pool.places);
  return { fullName, firstName, lastName, region, city, country };
}

function demoEmail(rng: Random, person: Identity, taken: Set<string>): string {
  const first = asciiLetters(person.firstName) || "member";
  const last = asciiLetters(person.lastName) || "demo";
  for (;;) {
    const email = `${first}.${last}.${String(rng.int(1000, 9999))}@${DEMO_EMAIL_DOMAIN}`;
    if (!taken.has(email)) {
      taken.add(email);
      return email;
    }
  }
}

export function demoUsername(rng: Random, fullName: string, taken: Set<string>): string {
  const base = usernameBase(fullName);
  for (let attempt = 0; ; attempt += 1) {
    const candidate = `${base}-${rng.base36(attempt < 20 ? 4 : 6)}`;
    if (isValidUsernameFormat(candidate) && !isReservedUsername(candidate) && !taken.has(candidate)) {
      taken.add(candidate);
      return candidate;
    }
  }
}

function accountAgeDays(rng: Random, role: "CLIENT" | "FREELANCER", ages: "seed" | "generate"): number {
  if (ages === "generate") return rng.float(5, 120);
  if (role === "CLIENT") {
    return rng.weighted<() => number>([
      [() => rng.float(250, 364), 50],
      [() => rng.float(90, 250), 35],
      [() => rng.float(20, 90), 15],
    ])();
  }
  return rng.weighted<() => number>([
    [() => rng.float(200, 364), 45],
    [() => rng.float(60, 200), 35],
    [() => rng.float(7, 60), 20],
  ])();
}

function lastActive(rng: Random, createdAt: Date, anchor: Date): Date {
  const recent = daysBefore(anchor, rng.float(0.02, 30));
  return recent.getTime() > createdAt.getTime() ? recent : addMs(createdAt, HOUR_MS);
}

// Clients -------------------------------------------------------------------------------

function industriesFor(taxonomy: Taxonomy): readonly IndustryProfile[] {
  const usable = INDUSTRIES.filter((industry) => industry.categories.some((slug) => taxonomy.categoryBySlug.has(slug)));
  return usable.length > 0 ? usable : INDUSTRIES;
}

function companyName(rng: Random, size: CompanySize, industry: IndustryProfile, taken: Set<string>): string {
  if (size === "SOLO" && rng.chance(0.55)) return "";
  for (let attempt = 0; attempt < 30; attempt += 1) {
    const noun = size === "SOLO" ? rng.pick(["Studio", "Consulting", "Works"]) : rng.pick(industry.nameNouns);
    const name = `${rng.pick(COMPANY_NAME_STEMS)} ${noun}`;
    if (!taken.has(name)) {
      taken.add(name);
      return name;
    }
  }
  return "";
}

const TYPICAL_BUDGET_RUPEES: Record<CompanySize, readonly [number, number]> = {
  SOLO: [10000, 40000],
  "2_10": [20000, 80000],
  "11_50": [40000, 150000],
  "51_200": [75000, 300000],
  "201_1000": [100000, 500000],
  "1000_PLUS": [200000, 800000],
};

export function buildClient(context: PeopleContext, index: number, usedNames: Set<string>, fixed?: Partial<Identity> & { companyName?: string; size?: CompanySize; industryName?: string; createdAt?: Date }): WorldClient {
  const { rng: parent, taxonomy, anchor, taken } = context;
  const rng = parent.fork(`client:${index}`);
  const region = rng.weighted(CLIENT_REGION_WEIGHTS);
  const person = { ...identity(rng, region, usedNames, true), ...fixed };
  const createdAt = fixed?.createdAt ?? daysBefore(anchor, accountAgeDays(rng, "CLIENT", context.ages));
  const size = fixed?.size ?? rng.weighted(COMPANY_SIZE_WEIGHTS);
  const industries = industriesFor(taxonomy);
  const industry =
    (fixed?.industryName ? industries.find((candidate) => candidate.name === fixed.industryName) : undefined) ?? rng.pick(industries);
  const company = fixed?.companyName ?? companyName(rng, size, industry, taken.companyNames);
  const categories = industry.categories
    .map((slug) => taxonomy.categoryBySlug.get(slug))
    .filter((category): category is TaxonomyCategory => Boolean(category))
    .slice(0, rng.int(2, 5));
  const description =
    size === "SOLO"
      ? [rng.pick(SOLO_DESCRIPTIONS), rng.chance(0.5) ? rng.pick(CLIENT_DESCRIPTION_CLOSERS) : ""].filter(Boolean).join(" ")
      : `${fillTemplate(rng.pick(industry.descriptions), { place: person.city, country: person.country })} ${rng.pick(CLIENT_DESCRIPTION_CLOSERS)}`;
  const [budgetLow, budgetHigh] = TYPICAL_BUDGET_RUPEES[size];
  const typicalBudget = rng.chance(0.55)
    ? { minMinor: Math.round(budgetLow / 1000) * 100_000, maxMinor: Math.round(budgetHigh / 1000) * 100_000 }
    : null;
  const preferredExperience = rng.chance(0.45)
    ? rng.weighted<ExperienceLevel>([
        ["INTERMEDIATE", 50],
        ["EXPERT", 35],
        ["ENTRY", 15],
      ])
    : null;
  return {
    key: `client:${index}`,
    id: null,
    role: "CLIENT",
    createdAt,
    fullName: person.fullName,
    firstName: person.firstName,
    email: demoEmail(rng, person, taken.emails),
    username: demoUsername(rng, person.fullName, taken.usernames),
    region: person.region,
    city: person.city,
    country: person.country,
    lastActiveAt: lastActive(rng, createdAt, anchor),
    showcase: false,
    existing: false,
    subscription: null,
    profileId: null,
    companyName: company,
    companySize: size,
    industry,
    description,
    categories: categories.length > 0 ? categories : [rng.weighted(taxonomy.categories.map((category) => [category, category.weight] as const))],
    typicalBudget,
    preferredExperience,
    displayName: company || person.fullName,
  };
}

// Freelancers ---------------------------------------------------------------------------

interface FreelancerSkeleton {
  index: number;
  rng: Random;
  person: Identity;
  createdAt: Date;
  category: TaxonomyCategory;
  level: ExperienceLevel;
  years: number;
  portfolioCount: number;
}

export interface FreelancerOverrides {
  person?: Identity;
  createdAt?: Date;
  categorySlug?: string;
  level?: ExperienceLevel;
  years?: number;
  availability?: WorldFreelancer["availability"];
  portfolioCount?: number;
}

function skeleton(context: PeopleContext, index: number, usedNames: Set<string>, overrides: FreelancerOverrides = {}): FreelancerSkeleton {
  const rng = context.rng.fork(`freelancer:${index}`);
  const region = rng.weighted(FREELANCER_REGION_WEIGHTS);
  const person = overrides.person ?? identity(rng, region, usedNames, true);
  const category =
    (overrides.categorySlug ? context.taxonomy.categoryBySlug.get(overrides.categorySlug) : undefined) ??
    rng.weighted(context.taxonomy.categories.map((candidate) => [candidate, candidate.weight] as const));
  const level = overrides.level ?? rng.weighted(EXPERIENCE_WEIGHTS);
  const [minYears, maxYears] = YEARS_BY_LEVEL[level];
  return {
    index,
    rng,
    person,
    createdAt: overrides.createdAt ?? daysBefore(context.anchor, accountAgeDays(rng, "FREELANCER", context.ages)),
    category,
    level,
    years: overrides.years ?? rng.int(minYears, maxYears),
    portfolioCount: overrides.portfolioCount ?? 0,
  };
}

/** Spreads `total` portfolio projects over freelancers (more for experienced people, at most what their templates allow). */
function allocatePortfolio(rng: Random, skeletons: FreelancerSkeleton[], total: number): void {
  const capacity = (entry: FreelancerSkeleton) => Math.min(MAX_PORTFOLIO_PER_FREELANCER, entry.category.content.portfolio.length);
  let remaining = total - skeletons.reduce((sum, entry) => sum + entry.portfolioCount, 0);
  const open = () => skeletons.filter((entry) => entry.portfolioCount < capacity(entry));
  while (remaining > 0) {
    const candidates = open();
    if (candidates.length === 0) break;
    const entry = rng.weighted(candidates.map((candidate) => [candidate, PORTFOLIO_WEIGHT_BY_LEVEL[candidate.level]] as const));
    entry.portfolioCount += 1;
    remaining -= 1;
  }
}

function skillNames(skills: readonly TaxonomySkill[]): Record<string, string> {
  const [s1, s2, s3] = skills;
  const first = s1?.name ?? "";
  return { s1: first, s2: s2?.name ?? first, s3: s3?.name ?? s2?.name ?? first };
}

function pickSkills(rng: Random, taxonomy: Taxonomy, category: TaxonomyCategory, required: readonly TaxonomySkill[]): TaxonomySkill[] {
  const chosen = new Map<string, TaxonomySkill>();
  for (const skill of required) chosen.set(skill.slug, skill);
  const target = Math.max(chosen.size, rng.int(6, 12));
  const content = category.content;
  const weights = new Map<string, number>();
  for (const job of content.jobs) job.skills.forEach((slug, position) => weights.set(slug, (weights.get(slug) ?? 0) + (position < 3 ? 3 : 1)));
  for (const project of content.portfolio) for (const slug of project.skills) weights.set(slug, (weights.get(slug) ?? 0) + 2);
  const pool = [...weights.entries()]
    .map(([slug, weight]) => [taxonomy.skillBySlug.get(slug), weight] as const)
    .filter((entry): entry is readonly [TaxonomySkill, number] => Boolean(entry[0]));
  while (chosen.size < target && pool.some(([skill]) => !chosen.has(skill.slug))) {
    const skill = rng.weighted(pool.filter(([candidate]) => !chosen.has(candidate.slug)));
    chosen.set(skill.slug, skill);
  }
  for (const skill of rng.shuffle(category.skills)) {
    if (chosen.size >= target) break;
    chosen.set(skill.slug, skill);
  }
  const relatedSkills = content.related
    .map((slug) => taxonomy.categoryBySlug.get(slug))
    .filter((related): related is TaxonomyCategory => Boolean(related))
    .flatMap((related) => related.skills);
  for (const skill of rng.sample(relatedSkills, rng.int(0, 2))) {
    if (chosen.size >= PROFILE_SKILLS_MAX) break;
    chosen.set(skill.slug, skill);
  }
  return [...chosen.values()].slice(0, PROFILE_SKILLS_MAX);
}

function languagesFor(rng: Random, region: RegionKey, country: string): WorldFreelancer["languages"] {
  const pool = REGIONS[region];
  const english: LanguageProficiency =
    region === "anglo" ? "NATIVE" : region === "india" || region === "africa" ? rng.weighted<LanguageProficiency>([["FLUENT", 80], ["NATIVE", 10], ["CONVERSATIONAL", 10]]) : rng.weighted<LanguageProficiency>([["FLUENT", 60], ["CONVERSATIONAL", 40]]);
  const languages: WorldFreelancer["languages"] = [{ name: "English", proficiency: english }];
  if (region === "anglo") {
    if (rng.chance(0.3)) languages.push({ name: rng.pick(pool.languages), proficiency: rng.pick<LanguageProficiency>(["BASIC", "CONVERSATIONAL"]) });
    return languages;
  }
  const native = rng.pick(pool.languages);
  languages.push({ name: native, proficiency: "NATIVE" });
  if (region === "india" && native !== "Hindi" && rng.chance(0.7)) languages.push({ name: "Hindi", proficiency: rng.pick<LanguageProficiency>(["FLUENT", "CONVERSATIONAL"]) });
  if (region === "india" && country !== "India" && rng.chance(0.3)) languages.push({ name: "Arabic", proficiency: "BASIC" });
  return languages;
}

function educationFor(rng: Random, region: RegionKey, country: string, years: number, degrees: readonly string[], anchor: Date): WorldFreelancer["education"] {
  const schools = SCHOOLS[region === "india" && country !== "India" ? "india" : region];
  const graduated = anchor.getUTCFullYear() - years - rng.int(0, 2);
  const entries: WorldFreelancer["education"] = [
    { school: rng.pick(schools), degree: degrees.length > 0 ? rng.pick(degrees) : null, from: graduated - rng.int(3, 4), to: graduated },
  ];
  if (rng.chance(0.2) && degrees.length > 1) {
    const second = rng.pick(degrees.filter((degree) => degree !== entries[0]?.degree));
    entries.unshift({ school: rng.pick(schools), degree: second, from: graduated, to: graduated + 2 });
  }
  return entries;
}

function certificationsFor(rng: Random, level: ExperienceLevel, years: number, options: readonly { name: string; issuer: string }[], anchor: Date): WorldFreelancer["certifications"] {
  const likely = level === "ENTRY" ? 0.25 : 0.6;
  if (options.length === 0 || !rng.chance(likely)) return [];
  const thisYear = anchor.getUTCFullYear();
  return rng.sample(options, rng.int(1, 2)).map((option) => ({
    name: option.name,
    issuer: option.issuer,
    year: rng.int(Math.max(thisYear - years, thisYear - 10), thisYear),
  }));
}

function hourlyRate(rng: Random, skeletonEntry: FreelancerSkeleton): number {
  const [low, high] = skeletonEntry.category.content.rates[skeletonEntry.level];
  const international = skeletonEntry.person.country !== "India";
  const rupees = rng.float(low, high) * (international ? rng.float(1.3, 1.8) : 1);
  return Math.max(100, Math.round(rupees / 50) * 50) * 100;
}

/**
 * The project's name or one of its variants ("{client}" filled with the
 * client its description names): never a title this freelancer already
 * shows, and the one the fewest portfolios of the batch use.
 */
function portfolioTitle(rng: Random, template: PortfolioTemplate, client: string, shown: ReadonlySet<string>, used: UsageCount): string {
  const candidates = [template.title, ...template.titles]
    .map((title) => fillTemplate(title, { client }))
    .filter((title) => title.length <= LIMITS.portfolio.titleMax && !shown.has(title));
  const title = candidates.length > 0 ? pickLeastUsed(rng, candidates, (candidate) => used.of(candidate)) : template.title;
  used.add(title);
  return title;
}

function portfolioProjects(
  rng: Random,
  freelancer: WorldFreelancer,
  templates: readonly PortfolioTemplate[],
  anchor: Date,
  taxonomy: Taxonomy,
  used: UsageCount,
): WorldPortfolio[] {
  const owned = new Map(freelancer.skills.map((skill) => [skill.slug, skill]));
  const shown = new Set<string>();
  return templates.map((template, position) => {
    const projectRng = rng.fork(`portfolio:${position}`);
    let skills = template.skills.map((slug) => owned.get(slug)).filter((skill): skill is TaxonomySkill => Boolean(skill));
    if (skills.length === 0) skills = projectRng.sample(freelancer.skills, Math.min(3, freelancer.skills.length));
    const firstSkills = skillNames(skills);
    const client = projectRng.pick(portfolioClients(template.title));
    const description = fillTemplate(template.description, { client, ...firstSkills });
    const createdAt = between(() => projectRng.next(), addMs(freelancer.createdAt, 2 * HOUR_MS), daysBefore(anchor, 0.5));
    const completedAt = addDays(createdAt, -projectRng.float(3, 400));
    // Drawn after everything else the project draws, so the choice of title never moves its dates.
    const title = portfolioTitle(projectRng, template, client, shown, used);
    shown.add(title);
    const category = taxonomy.categoryBySlug.get(freelancer.category.slug) ?? freelancer.category;
    return { id: null, freelancer, title, description, category, skills, createdAt, completedAt };
  });
}

/**
 * A headline from the category's patterns, filled with the freelancer's role
 * and skills: one no other freelancer of the batch has yet, then the least
 * used, within the profile limit (the role alone when no pattern fits).
 */
function pickHeadline(rng: Random, patterns: readonly string[], values: Readonly<Record<string, string>>, role: string, used: UsageCount): string {
  const candidates = patterns
    .map((pattern) => fillTemplate(pattern, values))
    .filter((candidate) => candidate.length <= LIMITS.freelancerProfile.headlineMax);
  const headline = candidates.length > 0 ? pickLeastUsed(rng, candidates, (candidate) => used.of(candidate)) : role;
  used.add(headline);
  return headline;
}

export function buildFreelancers(
  context: PeopleContext,
  count: number,
  portfolioTotal: number,
  firstIndex: number,
  usedNames: Set<string>,
  pinned: readonly FreelancerOverrides[] = [],
): { freelancers: WorldFreelancer[]; portfolio: WorldPortfolio[] } {
  const skeletons: FreelancerSkeleton[] = [];
  for (let offset = 0; offset < count; offset += 1) {
    skeletons.push(skeleton(context, firstIndex + offset, usedNames, pinned[offset]));
  }
  allocatePortfolio(context.rng.fork("portfolio-allocation"), skeletons, portfolioTotal);

  const freelancers: WorldFreelancer[] = [];
  const portfolio: WorldPortfolio[] = [];
  for (const entry of skeletons) {
    const { rng, person, category, level, years } = entry;
    const content = category.content;
    const templates = rng.sample(content.portfolio, entry.portfolioCount);
    const required = templates
      .flatMap((template) => template.skills)
      .map((slug) => context.taxonomy.skillBySlug.get(slug))
      .filter((skill): skill is TaxonomySkill => Boolean(skill));
    const skills = pickSkills(rng, context.taxonomy, category, required.slice(0, PROFILE_SKILLS_MAX));
    const role = rng.pick(content.roles);
    const values = { role, years: yearsText(years), city: person.city, ...skillNames(rng.shuffle(skills.slice(0, 5))) };
    const headline = pickHeadline(rng, content.headlines, values, role, context.usage.headlines);
    const pinnedAvailability = pinned[entry.index - firstIndex]?.availability;
    const availability =
      pinnedAvailability ??
      rng.weighted<WorldFreelancer["availability"]>([
        ["AVAILABLE", 60],
        ["LIMITED", 30],
        ["UNAVAILABLE", 10],
      ]);
    const bio = [
      fillTemplate(rng.pick(content.bioOpeners), values),
      fillTemplate(rng.pick(content.bioWork), values),
      rng.pick(BIO_APPROACH),
      rng.pick(BIO_AVAILABILITY[availability]),
    ].join("\n\n");
    const freelancer: WorldFreelancer = {
      key: `freelancer:${entry.index}`,
      id: null,
      role: "FREELANCER",
      createdAt: entry.createdAt,
      fullName: person.fullName,
      firstName: person.firstName,
      email: demoEmail(rng, person, context.taken.emails),
      username: demoUsername(rng, person.fullName, context.taken.usernames),
      region: person.region,
      city: person.city,
      country: person.country,
      lastActiveAt: lastActive(rng, entry.createdAt, context.anchor),
      showcase: false,
      existing: false,
      subscription: null,
      profileId: null,
      category,
      content,
      level,
      years,
      rate: hourlyRate(rng, entry),
      skills,
      headline,
      bio,
      languages: languagesFor(rng, person.region, person.country),
      education: educationFor(rng, person.region, person.country, years, content.degrees, context.anchor),
      certifications: certificationsFor(rng, level, years, content.certifications, context.anchor),
      availability,
      visibility: rng.chance(0.97) ? "PUBLIC" : "PRIVATE",
      portfolio: [],
      proposalsByMonth: new Map(),
    };
    freelancer.portfolio = portfolioProjects(rng, freelancer, templates, context.anchor, context.taxonomy, context.usage.portfolioTitles);
    freelancers.push(freelancer);
    portfolio.push(...freelancer.portfolio);
  }
  return { freelancers, portfolio };
}

export function buildClients(context: PeopleContext, count: number, firstIndex: number, usedNames: Set<string>): WorldClient[] {
  const clients: WorldClient[] = [];
  for (let offset = 0; offset < count; offset += 1) clients.push(buildClient(context, firstIndex + offset, usedNames));
  return clients;
}

/** Moves an account's creation earlier when it must predate something (never later). */
export function ensureCreatedBefore(user: { createdAt: Date; existing: boolean; showcase: boolean }, moment: Date, rng: Random): void {
  if (user.existing || user.createdAt.getTime() < moment.getTime() - MINUTE_MS) return;
  user.createdAt = addDays(moment, -rng.float(1, 20));
}
