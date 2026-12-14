// What: prepares a FORGE database: marks a local database "development" (a remote one "production"), closes extra open membership checkouts that would block the one-open-checkout index, syncs every model's indexes, creates the missing indexes on Better Auth's collections (sessions, accounts, verifications, rateLimits; never drops any), inserts missing taxonomy entries and the default platform settings, and removes retired free/premium plan limits.
// Inputs: MONGODB_URI / MONGODB_DB_NAME (env or .env.local); --confirm-development-database (first run on a local database that already holds accounts); --allow-remote (operator only, production deployments).
// Outputs: structured log lines (target, index changes, taxonomy and settings counts); exit code 0 on success, 1 on failure, 2 when the target is refused.
import mongoose, { type AnyBulkWriteOperation } from "mongoose";
import { ensureAuthIndexes } from "@/server/auth/indexes";
import { connectDB, disconnectDB } from "@/server/db/connect";
import { formatDatabaseTarget, markDatabaseEnvironment, markLocalDevelopmentDatabase } from "@/server/db/safety";
import { logger } from "@/server/logger";
import { CategoryModel, type CategoryAttrs } from "@/server/models/category";
import { ALL_MODELS, type RegisteredModel } from "@/server/models/registry";
import { SkillModel, type SkillAttrs } from "@/server/models/skill";
import { ensurePlatformSettingsDocument, removeRetiredPlanSettings } from "@/server/services/settings";
import { closeExtraOpenCheckouts } from "@/server/services/billing/membership";
import { TAXONOMY } from "@/server/taxonomy-data";
import { guardScriptTarget, hasFlag } from "./lib/target";

const SCRIPT = "pnpm db:init";

interface IndexReport {
  model: string;
  collection: string;
  created: string[];
  dropped: string[];
  /** Remote databases only: indexes not in the schema, left in place. */
  keptExtra: string[];
}

function describeIndexKeys(keys: unknown): string {
  return JSON.stringify(keys);
}

/**
 * Local databases: make the indexes match the schemas exactly (create
 * missing, drop unknown). Remote databases: only create missing indexes.
 * Outside production Mongoose also builds missing indexes on its own when it
 * connects, so `created` lists what was missing when this script looked.
 */
async function syncModelIndexes(model: RegisteredModel, local: boolean): Promise<IndexReport> {
  const diff = await model.diffIndexes();
  // Mongoose's automatic build may have failed on data this script prepared
  // only afterwards (closeExtraOpenCheckouts); the explicit sync below builds
  // what is missing and fails on any real problem.
  await model.init().catch(() => undefined);
  const report: IndexReport = {
    model: model.modelName,
    collection: model.collection.collectionName,
    created: diff.toCreate.map(describeIndexKeys),
    dropped: [],
    keptExtra: [],
  };
  if (local) {
    report.dropped = await model.syncIndexes();
  } else {
    await model.createIndexes();
    report.keptExtra = diff.toDrop.map(String);
  }
  return report;
}

/** Insert categories and skills whose slug does not exist yet; existing entries are never changed. */
async function insertMissingTaxonomy() {
  const now = new Date();
  const categoryOps: AnyBulkWriteOperation<CategoryAttrs>[] = TAXONOMY.map((category) => ({
    updateOne: {
      filter: { slug: category.slug },
      update: {
        $setOnInsert: {
          name: category.name,
          slug: category.slug,
          description: category.description,
          icon: category.icon,
          order: category.order,
          isActive: true,
          createdAt: now,
          updatedAt: now,
        },
      },
      upsert: true,
      timestamps: false,
    },
  }));
  const categoryResult = await CategoryModel.bulkWrite(categoryOps, { ordered: false });

  const categories = await CategoryModel.find(
    { slug: { $in: TAXONOMY.map((category) => category.slug) } },
    { slug: 1 },
  ).lean();
  const categoryIdBySlug = new Map(categories.map((category) => [category.slug, category._id]));

  const skillOps: AnyBulkWriteOperation<SkillAttrs>[] = TAXONOMY.flatMap((category) => {
    const categoryId = categoryIdBySlug.get(category.slug);
    if (!categoryId) throw new Error(`Category "${category.slug}" is missing after the upsert.`);
    return category.skills.map((skill) => ({
      updateOne: {
        filter: { slug: skill.slug },
        update: {
          $setOnInsert: {
            name: skill.name,
            slug: skill.slug,
            category: categoryId,
            isActive: true,
            createdAt: now,
            updatedAt: now,
          },
        },
        upsert: true,
        timestamps: false,
      },
    }));
  });
  const skillResult = await SkillModel.bulkWrite(skillOps, { ordered: false });

  return {
    categoriesInserted: categoryResult.upsertedCount,
    categoriesAlreadyPresent: categoryOps.length - categoryResult.upsertedCount,
    skillsInserted: skillResult.upsertedCount,
    skillsAlreadyPresent: skillOps.length - skillResult.upsertedCount,
  };
}

async function main(): Promise<void> {
  const target = guardScriptTarget("db:init", { remoteAllowed: true });
  const local = target.loopbackOnly;

  await connectDB();

  let marker: string;
  if (local) {
    marker = await markLocalDevelopmentDatabase(SCRIPT, {
      confirmExistingData: hasFlag("--confirm-development-database"),
    });
  } else {
    await markDatabaseEnvironment("production", SCRIPT);
    marker = "production";
  }
  logger.info("db_init.target", { target: formatDatabaseTarget(target), local, marker });

  // A database written before one_open_membership_checkout existed may hold
  // several open membership checkouts per member, which the index refuses.
  const extraOpenCheckoutsClosed = await closeExtraOpenCheckouts();

  const indexReports: IndexReport[] = [];
  for (const model of ALL_MODELS) {
    const report = await syncModelIndexes(model, local);
    indexReports.push(report);
    if (report.created.length > 0 || report.dropped.length > 0 || report.keptExtra.length > 0) {
      logger.info("db_init.indexes_changed", { ...report });
    }
  }

  // Better Auth's collections have no Mongoose models: create their indexes
  // here (local and remote alike; existing indexes are never dropped).
  const db = mongoose.connection.db;
  if (!db) throw new Error("The database connection is not open.");
  const authIndexes = await ensureAuthIndexes(db);
  if (authIndexes.created.length > 0) logger.info("db_init.auth_indexes_created", { created: authIndexes.created });

  const taxonomy = await insertMissingTaxonomy();
  const settings = await ensurePlatformSettingsDocument();
  const planCleanup = await removeRetiredPlanSettings();

  logger.info("db_init.complete", {
    target: formatDatabaseTarget(target),
    marker,
    models: indexReports.length,
    indexesCreated: indexReports.reduce((sum, report) => sum + report.created.length, 0),
    indexesDropped: indexReports.reduce((sum, report) => sum + report.dropped.length, 0),
    authIndexesCreated: authIndexes.created.length,
    authIndexesPresent: authIndexes.present.length,
    extraOpenCheckoutsClosed,
    ...taxonomy,
    // A production database starts with "Show demo data" off (§17).
    platformSettings: settings.created ? `created with defaults, demo mode ${settings.demoMode ? "on" : "off"}` : "already present",
    ...planCleanup,
  });
}

main()
  .catch((error: unknown) => {
    logger.error("db_init.failed", { error });
    process.exitCode = 1;
  })
  .finally(() => disconnectDB());
