import "server-only";
import type { Model } from "mongoose";
import type { Viewer } from "@/server/auth/viewer";
import { connectDB } from "@/server/db/connect";
import { ClientProfileModel } from "@/server/models/client-profile";
import { PortfolioProjectModel } from "@/server/models/portfolio-project";
import { ReviewModel } from "@/server/models/review";
import { UserModel } from "@/server/models/user";
import {
  REALM_GROUP_STAGE,
  countListedFreelancersByRealm,
  countListedJobsByRealm,
  toRealmSplit,
  type RealmSplit,
} from "@/server/services/marketplace/realm";
import { getDemoVisibility } from "@/server/services/settings/demo";
import { assertAnalyticsAccess, cachedAnalytics } from "./shared";

/**
 * Marketplace inventory for /admin (docs/ARCHITECTURE.md §17, owner decision
 * 2026-12-15): what members can browse, genuine and sample counted apart with
 * the public listing rules. It is the only admin view that shows both realms,
 * side by side and never summed; sample inventory is never counted as
 * activity.
 */

export interface MarketplaceInventoryDTO {
  generatedAt: string;
  /** "Show demo data": while it is off, members see the genuine inventory only. */
  demoMode: boolean;
  /** Open, public, not removed and not deleted (§8). */
  listedJobs: RealmSplit;
  /** Listed in the directory (§8, §18). */
  listedFreelancers: RealmSplit;
  /** Profiles of active, non-deleted client accounts. */
  clientProfiles: RealmSplit;
  /** Portfolio projects not deleted. */
  portfolioProjects: RealmSplit;
  /** Reviews not removed by moderation. */
  reviewsShown: RealmSplit;
}

type InventoryCounts = Omit<MarketplaceInventoryDTO, "demoMode">;

interface RealmRow {
  _id: boolean | null;
  count: number;
}

/** Client profiles whose account is an active, non-deleted client, by realm. */
async function countClientProfilesByRealm(): Promise<RealmSplit> {
  const rows = await ClientProfileModel.aggregate<RealmRow>([
    {
      $lookup: {
        from: UserModel.collection.collectionName,
        localField: "user",
        foreignField: "_id",
        as: "account",
        pipeline: [{ $match: { role: "CLIENT", status: "ACTIVE", deletedAt: null } }, { $project: { _id: 1 } }],
      },
    },
    { $match: { "account.0": { $exists: true } } },
    REALM_GROUP_STAGE,
  ]);
  return toRealmSplit(rows);
}

/** Documents of a soft-deleted collection that are not deleted, by realm. */
async function countNotDeletedByRealm<T>(model: Model<T>): Promise<RealmSplit> {
  return toRealmSplit(await model.aggregate<RealmRow>([{ $match: { deletedAt: null } }, REALM_GROUP_STAGE]));
}

async function loadInventory(): Promise<InventoryCounts> {
  await connectDB();
  const [listedJobs, listedFreelancers, clientProfiles, portfolioProjects, reviewsShown] = await Promise.all([
    countListedJobsByRealm(),
    countListedFreelancersByRealm(),
    countClientProfilesByRealm(),
    countNotDeletedByRealm(PortfolioProjectModel),
    countNotDeletedByRealm(ReviewModel),
  ]);
  return { generatedAt: new Date().toISOString(), listedJobs, listedFreelancers, clientProfiles, portfolioProjects, reviewsShown };
}

/**
 * The inventory panel on /admin: counts cached 60 s (cleared with the other
 * analytics by seed, generate and reset), demo mode read fresh.
 */
export async function getMarketplaceInventory(viewer: Pick<Viewer, "role">): Promise<MarketplaceInventoryDTO> {
  assertAnalyticsAccess(viewer);
  const [counts, { demoMode }] = await Promise.all([cachedAnalytics("inventory", "both", loadInventory), getDemoVisibility()]);
  return { ...counts, demoMode };
}
