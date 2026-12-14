import "server-only";
import type { Types } from "mongoose";
import type { CompanySize, ExperienceLevel } from "@/lib/domain/enums";
import { env } from "@/lib/env";
import { connectDB } from "@/server/db/connect";
import { logger } from "@/server/logger";
import { ClientProfileModel } from "@/server/models/client-profile";
import { DemoMetadataModel } from "@/server/models/demo-metadata";
import { FreelancerProfileModel } from "@/server/models/freelancer-profile";
import { ProposalModel } from "@/server/models/proposal";
import { UserModel } from "@/server/models/user";
import { getPlatformSettings } from "@/server/services/settings";
import { claimBatch, completeBatch, failBatch, startBatch, type DemoBatchRecord } from "./batches";
import { buildGenerateWorld, validateGenerateQuantities, type GenerateQuantities } from "./build/assemble";
import { buildDocuments, documentCounts } from "./build/documents";
import { removeDemoDocuments } from "./cleanup";
import { INDUSTRIES } from "./content/companies";
import { auditDemoOperation, invalidateDemoDependentCaches, loadTakenIdentifiers, progressReporter, resolveAnchor } from "./context";
import { loadTaxonomy, type Taxonomy, type TaxonomyCategory, type TaxonomySkill } from "./taxonomy";
import type { GenerateOptions, SeedReport } from "./types";
import type { WorldClient, WorldFreelancer } from "./world";
import { writeDocuments } from "./write";

/**
 * Additional demo batches: new clients, freelancers and jobs (with
 * proposals from new and earlier demo freelancers), each batch with its own
 * seed (base seed + batch number). Call through `generateAdditionalDemoData`,
 * which runs the production-data guard first.
 */

const SAMPLE_TITLES = 5;
const IST_OFFSET_MS = 330 * 60 * 1000;

function istMonth(date: Date): string {
  const local = new Date(date.getTime() + IST_OFFSET_MS);
  return `${local.getUTCFullYear()}-${String(local.getUTCMonth() + 1).padStart(2, "0")}`;
}

function firstName(fullName: string): string {
  return fullName.trim().split(/\s+/)[0] ?? fullName;
}

function regionOf(country: string): WorldFreelancer["region"] {
  return country === "India" ? "india" : "anglo";
}

/** Demo people of earlier batches (showcase accounts excluded), as generator records that are never rewritten. */
export async function loadExistingDemoPeople(taxonomy: Taxonomy, anchor: Date): Promise<{ clients: WorldClient[]; freelancers: WorldFreelancer[] }> {
  await connectDB();
  const users = await UserModel.find({ isDemo: true, isShowcase: { $ne: true }, deletedAt: null, status: "ACTIVE", role: { $in: ["CLIENT", "FREELANCER"] } })
    .select({ fullName: 1, email: 1, username: 1, role: 1, createdAt: 1, lastActiveAt: 1 })
    .lean();
  const ids = users.map((user) => user._id);
  const since = new Date(anchor.getTime() - 70 * 24 * 60 * 60 * 1000);
  const [freelancerProfiles, clientProfiles, recentProposals] = await Promise.all([
    FreelancerProfileModel.find({ user: { $in: ids } }).lean(),
    ClientProfileModel.find({ user: { $in: ids } }).lean(),
    ProposalModel.find({ freelancer: { $in: ids }, createdAt: { $gte: since } }).select({ freelancer: 1, createdAt: 1 }).lean(),
  ]);
  const usersById = new Map(users.map((user) => [user._id.toHexString(), user]));
  const proposalsByMonth = new Map<string, Map<string, number>>();
  for (const proposal of recentProposals) {
    const key = proposal.freelancer.toHexString();
    const months = proposalsByMonth.get(key) ?? new Map<string, number>();
    const month = istMonth(proposal.createdAt);
    months.set(month, (months.get(month) ?? 0) + 1);
    proposalsByMonth.set(key, months);
  }

  const base = (id: Types.ObjectId, country: string, city: string | null | undefined) => {
    const user = usersById.get(id.toHexString());
    if (!user) return null;
    return {
      key: `existing:${id.toHexString()}`,
      id,
      createdAt: user.createdAt,
      fullName: user.fullName,
      firstName: firstName(user.fullName),
      email: user.email,
      username: user.username ?? "",
      region: regionOf(country),
      city: city ?? "",
      country,
      lastActiveAt: user.lastActiveAt ?? user.createdAt,
      showcase: false,
      existing: true,
      subscription: null,
    };
  };

  const freelancers: WorldFreelancer[] = [];
  for (const profile of freelancerProfiles) {
    const category = profile.primaryCategory ? taxonomy.categoryById.get(profile.primaryCategory.toHexString()) : undefined;
    const common = base(profile.user, profile.location.country, profile.location.city);
    if (!category || !common) continue;
    const skills = profile.skills.map((skill) => taxonomy.skillById.get(skill.toHexString())).filter((skill): skill is TaxonomySkill => Boolean(skill));
    freelancers.push({
      ...common,
      role: "FREELANCER",
      profileId: profile._id,
      category,
      content: category.content,
      level: profile.experienceLevel ?? "INTERMEDIATE",
      years: profile.yearsExperience,
      rate: profile.hourlyRate,
      skills: skills.length > 0 ? skills : category.skills.slice(0, 5),
      headline: profile.headline,
      bio: profile.bio,
      languages: profile.languages.map((language) => ({ name: language.name, proficiency: language.proficiency })),
      education: [],
      certifications: [],
      availability: profile.availability,
      visibility: profile.visibility,
      portfolio: [],
      proposalsByMonth: proposalsByMonth.get(profile.user.toHexString()) ?? new Map(),
    });
  }

  const clients: WorldClient[] = [];
  for (const profile of clientProfiles) {
    const common = base(profile.user, profile.location.country, profile.location.city);
    if (!common) continue;
    const industry = INDUSTRIES.find((candidate) => candidate.name === profile.industry) ?? INDUSTRIES[0];
    if (!industry) continue;
    const categories = profile.hiringPreferences.categories
      .map((category) => taxonomy.categoryById.get(category.toHexString()))
      .filter((category): category is TaxonomyCategory => Boolean(category));
    const fallback = taxonomy.categories[0];
    const companySize: CompanySize = profile.companySize;
    const preferredExperience: ExperienceLevel | null = profile.hiringPreferences.preferredExperience ?? null;
    clients.push({
      ...common,
      role: "CLIENT",
      profileId: profile._id,
      companyName: profile.companyName,
      companySize,
      industry,
      description: profile.description ?? "",
      categories: categories.length > 0 ? categories : fallback ? [fallback] : [],
      typicalBudget: profile.hiringPreferences.typicalBudget
        ? { minMinor: profile.hiringPreferences.typicalBudget.minMinor, maxMinor: profile.hiringPreferences.typicalBudget.maxMinor }
        : null,
      preferredExperience,
      displayName: profile.companyName || common.fullName,
    });
  }
  return { clients, freelancers };
}

/** Seed of the next generated batch: the base seed (the initial seed's, else DEMO_SEED) plus the batch number. */
async function nextGenerateSeed(base: number | undefined): Promise<number> {
  const initial = base === undefined ? await DemoMetadataModel.findOne({ kind: "SEED", status: { $in: ["COMPLETE", "SEEDING"] } }).sort({ startedAt: -1 }).select({ seed: 1 }).lean() : null;
  const batchNumber = (await DemoMetadataModel.countDocuments({ kind: "GENERATE" })) + 1;
  return (base ?? initial?.seed ?? env().DEMO_SEED) + batchNumber;
}

function resolveGenerateQuantities(options: Partial<GenerateQuantities>): GenerateQuantities {
  return { jobs: options.jobs ?? 0, freelancers: options.freelancers ?? 0, clients: options.clients ?? 0 };
}

/** The quantities a batch recorded when it was prepared (the batch record is the source of truth). */
function recordedGenerateQuantities(batch: DemoBatchRecord): GenerateQuantities {
  const recorded = batch.quantities ?? {};
  return resolveGenerateQuantities({ jobs: recorded.jobs, freelancers: recorded.freelancers, clients: recorded.clients });
}

/** Validates and records a GENERATE batch (SEEDING, holding the lock); run it with `batchId`. */
export async function prepareGenerate(options: GenerateOptions): Promise<{ batchId: string; seed: number }> {
  const quantities = resolveGenerateQuantities(options);
  validateGenerateQuantities(quantities, Number.MAX_SAFE_INTEGER);
  await connectDB();
  const anchor = resolveAnchor(options.anchorDate);
  const taxonomy = await loadTaxonomy();
  const existing = await loadExistingDemoPeople(taxonomy, anchor);
  validateGenerateQuantities(quantities, existing.clients.length);
  const seed = await nextGenerateSeed(options.seed);
  const batch = await startBatch({ kind: "GENERATE", seed, actorId: options.actorId, quantities: { ...quantities }, anchorAt: options.anchorDate ? anchor : null });
  return { batchId: batch.batchId, seed };
}

export async function runGenerate(options: GenerateOptions): Promise<SeedReport> {
  const started = Date.now();
  const batchId = options.batchId ?? (await prepareGenerate(options)).batchId;
  const batch = await claimBatch(batchId, "GENERATE");
  const quantities = recordedGenerateQuantities(batch);
  const seed = batch.seed;
  const progress = progressReporter(batchId, options.onProgress);
  const incremented: [Types.ObjectId, number][] = [];
  logger.info("demo.generate_started", { batchId, seed, quantities });

  try {
    const anchor = resolveAnchor(batch.anchorAt ?? undefined);
    await progress({ stage: "Reading the taxonomy and earlier demo accounts", completed: 0, total: 0 });
    const taxonomy = await loadTaxonomy();
    const [existing, settings, identifiers] = await Promise.all([loadExistingDemoPeople(taxonomy, anchor), getPlatformSettings(), loadTakenIdentifiers()]);
    await progress({ stage: "Building the demo data", completed: 0, total: 0 });
    const world = buildGenerateWorld({
      seed,
      batchId,
      anchor,
      quantities,
      taxonomy,
      pricing: settings.pricing,
      taken: identifiers.taken,
      takenSlugs: identifiers.takenSlugs,
      existingClients: existing.clients,
      existingFreelancers: existing.freelancers,
    });
    const built = buildDocuments(world);
    await writeDocuments(built.documents, progress);
    for (const client of existing.clients) {
      const posted = client.id ? built.existing.jobsPostedByExistingClient.get(client.id.toHexString()) : undefined;
      if (!client.id || !posted) continue;
      await ClientProfileModel.updateOne({ user: client.id, isDemo: true }, { $inc: { jobsPosted: posted } });
      incremented.push([client.id, posted]);
    }
    const counts = documentCounts(built.documents);
    const total = Object.values(counts).reduce((sum, count) => sum + count, 0);
    await completeBatch(batchId, counts, anchor);
    const report: SeedReport = {
      batchId,
      kind: "GENERATE",
      seed,
      anchorAt: anchor.toISOString(),
      durationMs: Date.now() - started,
      counts,
      total,
      showcase: null,
      sampleJobTitles: world.jobs.slice(0, SAMPLE_TITLES).map((job) => job.title),
    };
    await auditDemoOperation(options.actorId, "demo.generate", batchId, { seed, quantities, total, counts, durationMs: report.durationMs });
    invalidateDemoDependentCaches();
    logger.info("demo.generate_completed", { batchId, total, durationMs: report.durationMs });
    return report;
  } catch (error) {
    logger.error("demo.generate_failed", { batchId, error });
    try {
      for (const [userId, posted] of incremented) await ClientProfileModel.updateOne({ user: userId, isDemo: true }, { $inc: { jobsPosted: -posted } });
      await removeDemoDocuments({ batchIds: [batchId] });
    } catch (cleanupError) {
      logger.error("demo.generate_cleanup_failed", { batchId, error: cleanupError });
    }
    await failBatch(batchId, error);
    throw error;
  }
}
