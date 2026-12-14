import { readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { ALL_MODELS } from "@/server/models/registry";
import { setupTestDatabase } from "../../helpers/db";

setupTestDatabase();

const MODELS_DIR = fileURLToPath(new URL("../../../src/server/models", import.meta.url));

/** docs/ARCHITECTURE.md §8: every application collection. */
const DOCUMENTED_COLLECTIONS = [
  "announcements",
  "auditLogs",
  "categories",
  "clientProfiles",
  "contactMessages",
  "contracts",
  "conversations",
  "counters",
  "demoMetadata",
  "disputes",
  "emailOutbox",
  "files",
  "freelancerProfiles",
  "invoices",
  "jobInvitations",
  "jobs",
  "messages",
  "milestones",
  "notifications",
  "platformSettings",
  "portfolioProjects",
  "proposals",
  "rateLimitBuckets",
  "reports",
  "reviews",
  "savedJobs",
  "skills",
  "subscriptions",
  "supportSessions",
  "transactions",
  "users",
  "webhookEvents",
  "withdrawals",
];

describe("model registry", () => {
  it("contains one model per model file", () => {
    const files = readdirSync(MODELS_DIR).filter(
      (file) => file.endsWith(".ts") && !file.startsWith("_") && file !== "registry.ts",
    );
    expect(ALL_MODELS).toHaveLength(files.length);
    expect(new Set(ALL_MODELS.map((model) => model.modelName)).size).toBe(ALL_MODELS.length);
  });

  it("covers every documented collection, each with an explicit camelCase name", () => {
    const collections = ALL_MODELS.map((model) => model.collection.collectionName).sort();
    expect(collections).toEqual([...DOCUMENTED_COLLECTIONS].sort());
    for (const model of ALL_MODELS) {
      expect(model.schema.get("collection"), model.modelName).toBe(model.collection.collectionName);
      expect(model.collection.collectionName).toMatch(/^[a-z][A-Za-z]*$/);
    }
  });

  it("builds every index without conflicts and leaves nothing to sync", async () => {
    await Promise.all(ALL_MODELS.map((model) => model.init()));
    for (const model of ALL_MODELS) {
      const diff = await model.diffIndexes();
      expect({ model: model.modelName, toCreate: diff.toCreate, toDrop: diff.toDrop }).toEqual({
        model: model.modelName,
        toCreate: [],
        toDrop: [],
      });
    }
  });
});
