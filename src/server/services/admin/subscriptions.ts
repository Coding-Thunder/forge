import "server-only";
import type { QueryFilter } from "mongoose";
import {
  PAYMENT_ENVIRONMENTS,
  SUBSCRIPTION_PLANS,
  SUBSCRIPTION_STATUSES,
  type PaymentEnvironment,
  type SubscriptionEndedReason,
  type SubscriptionPlan,
  type SubscriptionSource,
  type SubscriptionStatus,
} from "@/lib/domain/enums";
import type { PageParams, Paginated } from "@/lib/pagination";
import { SUBSCRIPTION_ENDING_WINDOWS } from "@/lib/validation/admin";
import { searchParamEnum, type SearchParamsRecord } from "@/lib/validation/common";
import { activeMembershipQuery } from "@/server/billing/entitlements";
import { connectDB } from "@/server/db/connect";
import { toIso, toIsoOrNull } from "@/server/db/dto";
import { paginateModel } from "@/server/db/pagination";
import { SubscriptionModel, type SubscriptionAttrs } from "@/server/models/subscription";
import { SUBSCRIPTION_REFERENCES, countGenuine, scopedStages } from "@/server/services/analytics/genuine";
import { isTestModeVisible } from "@/server/services/analytics/shared";
import { assertAdminPermission, loadUserRefs, userRefOrMissing, type AdminUserRefDTO, type AdminViewer } from "./shared";

/**
 * Membership records for the admin console (F8, admin.subscriptions.manage).
 * Read-only: grants and revocations happen on the member's user page through
 * F7's membership service. Sample memberships are a separate "Sample" source
 * and never mix with genuine ones; the summary counts genuine memberships
 * only (§17, services/analytics/genuine.ts).
 */

/** Paid, complimentary, or the labelled sample records ("DEMO"). */
export const SUBSCRIPTION_SOURCE_FILTERS = ["PAYMENT", "COMPLIMENTARY", "DEMO"] as const;
export type SubscriptionSourceFilter = (typeof SUBSCRIPTION_SOURCE_FILTERS)[number];

export interface AdminSubscriptionFilters {
  status?: SubscriptionStatus;
  plan?: SubscriptionPlan;
  source?: SubscriptionSourceFilter;
  environment?: PaymentEnvironment;
  /** Active memberships whose period ends within this many days. */
  endingWithinDays?: number;
}

export function parseAdminSubscriptionFilters(query: SearchParamsRecord): AdminSubscriptionFilters {
  const ending = searchParamEnum(query.ending, SUBSCRIPTION_ENDING_WINDOWS);
  return {
    status: searchParamEnum(query.status, SUBSCRIPTION_STATUSES),
    plan: searchParamEnum(query.plan, SUBSCRIPTION_PLANS),
    source: searchParamEnum(query.source, SUBSCRIPTION_SOURCE_FILTERS),
    environment: searchParamEnum(query.environment, PAYMENT_ENVIRONMENTS),
    endingWithinDays: ending ? Number(ending) : undefined,
  };
}

export interface AdminSubscriptionListItemDTO {
  id: string;
  user: AdminUserRefDTO | null;
  plan: SubscriptionPlan;
  source: SubscriptionSource;
  environment: PaymentEnvironment;
  status: SubscriptionStatus;
  endedReason: SubscriptionEndedReason | null;
  currentPeriodEnd: string | null;
  cancelAtPeriodEnd: boolean;
  periodsPaid: number;
  priceApplied: number;
  grantNote: string | null;
  /** ACTIVE with a period end still in the future. A stored ACTIVE that is not running is shown (and filtered) as expired. */
  running: boolean;
  isDemo: boolean;
  createdAt: string;
}

export async function listAdminSubscriptions(
  viewer: AdminViewer,
  filters: AdminSubscriptionFilters,
  params: PageParams,
  now: Date = new Date(),
): Promise<Paginated<AdminSubscriptionListItemDTO>> {
  assertAdminPermission(viewer, "admin.subscriptions.manage");
  await connectDB();
  const query: QueryFilter<SubscriptionAttrs> = { isDemo: filters.source === "DEMO" };
  if (filters.source === "PAYMENT" || filters.source === "COMPLIMENTARY") query.source = filters.source;
  if (filters.plan) query.plan = filters.plan;
  if (filters.environment) query.environment = filters.environment;
  if (filters.endingWithinDays) {
    query.status = "ACTIVE";
    query.currentPeriodEnd = { $gt: now, $lte: new Date(now.getTime() + filters.endingWithinDays * 24 * 60 * 60 * 1000) };
  } else if (filters.status === "ACTIVE") {
    // The effective state, as the Status column shows it: ACTIVE only while the period runs (§18 expiry on read).
    query.status = "ACTIVE";
    query.currentPeriodEnd = { $gt: now };
  } else if (filters.status === "EXPIRED") {
    // Also a stored ACTIVE whose period has ended but the maintenance run has not expired yet.
    query.$or = [{ status: "EXPIRED" }, { status: "ACTIVE", currentPeriodEnd: { $not: { $gt: now } } }];
  } else if (filters.status) {
    query.status = filters.status;
  }
  const page = await paginateModel(SubscriptionModel, query, {
    params,
    sort: filters.endingWithinDays ? { currentPeriodEnd: 1 } : { updatedAt: -1 },
    map: (subscription) => subscription,
  });
  const users = await loadUserRefs(page.items.map((subscription) => subscription.user));
  return {
    ...page,
    items: page.items.map((subscription) => ({
      id: subscription._id.toHexString(),
      user: userRefOrMissing(users, subscription.user),
      plan: subscription.plan,
      source: subscription.source,
      environment: subscription.environment,
      status: subscription.status,
      endedReason: subscription.endedReason ?? null,
      currentPeriodEnd: toIsoOrNull(subscription.currentPeriodEnd),
      cancelAtPeriodEnd: Boolean(subscription.cancelAtPeriodEnd),
      periodsPaid: subscription.periodsPaid ?? 0,
      priceApplied: subscription.priceApplied ?? 0,
      grantNote: subscription.grantNote ?? null,
      running:
        subscription.status === "ACTIVE" &&
        subscription.currentPeriodEnd instanceof Date &&
        subscription.currentPeriodEnd > now,
      isDemo: Boolean(subscription.isDemo),
      createdAt: toIso(subscription.createdAt),
    })),
  };
}

export interface ActiveMembersSummaryDTO {
  plans: Array<{ plan: SubscriptionPlan; paidLive: number; paidTest: number; complimentary: number }>;
  /** Genuine members whose membership gives access now (the §18 ACTIVE rule). */
  total: number;
  /** Whether the page shows the test-mode counts (`isTestModeVisible`). */
  testModeVisible: boolean;
}

/**
 * Running genuine memberships by plan: paid (live / test kept apart) and
 * complimentary. The total counts memberships that give access in this
 * process (`activeMembershipQuery`), so a test-mode membership, which gives
 * none in a real production deployment, is never counted there.
 */
export async function getActiveMembersSummary(viewer: AdminViewer, now: Date = new Date()): Promise<ActiveMembersSummaryDTO> {
  assertAdminPermission(viewer, "admin.subscriptions.manage");
  await connectDB();
  const [rows, total] = await Promise.all([
    SubscriptionModel.aggregate<{ _id: { plan: string; source: string; environment: string }; count: number }>([
      ...scopedStages("production", { status: "ACTIVE", currentPeriodEnd: { $gt: now } }, SUBSCRIPTION_REFERENCES),
      { $group: { _id: { plan: "$plan", source: "$source", environment: "$environment" }, count: { $sum: 1 } } },
    ]),
    countGenuine(SubscriptionModel, activeMembershipQuery(now), SUBSCRIPTION_REFERENCES),
  ]);
  const plans = SUBSCRIPTION_PLANS.map((plan) => {
    const entry = { plan, paidLive: 0, paidTest: 0, complimentary: 0 };
    for (const row of rows) {
      if (row._id.plan !== plan) continue;
      if (row._id.source === "COMPLIMENTARY") entry.complimentary += row.count;
      else if (row._id.environment === "LIVE") entry.paidLive += row.count;
      else if (row._id.environment === "TEST") entry.paidTest += row.count;
    }
    return entry;
  });
  return { plans, total, testModeVisible: isTestModeVisible(plans.reduce((sum, entry) => sum + entry.paidTest, 0)) };
}
