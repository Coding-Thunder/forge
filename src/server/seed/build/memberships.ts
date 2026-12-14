import "server-only";
import type { SubscriptionPlan } from "@/lib/domain/enums";
import type { PlatformPricing } from "@/lib/domain/platform-settings";
import { addCalendarMonthsIst } from "@/server/services/billing/period";
import { PLAN_PERIOD_MONTHS, quotePlan } from "@/server/services/billing/pricing";
import type { Random } from "../random";
import { addDays, addMs, between, daysBefore, HOUR_MS, maxDate, minDate } from "../time";
import type { WorldSubscription, WorldTransaction, WorldUser } from "../world";

/**
 * Demo memberships for about 30% of demo accounts: prepaid monthly or annual
 * periods, each with a demo SUBSCRIPTION_PAYMENT record (provider MANUAL,
 * environment NONE, labelled "Demo record"). They never grant access and are
 * never revenue: demo accounts get DEMO access from `user.isDemo`, and
 * analytics and entitlements ignore demo records.
 */

export const DEMO_RECORD_NOTE = "Demo record";
const MEMBERSHIP_SHARE = 0.3;

function payment(user: WorldUser, subscription: WorldSubscription, plan: SubscriptionPlan, amount: number, introApplied: boolean, at: Date): WorldTransaction {
  return {
    id: null,
    createdAt: at,
    kind: "SUBSCRIPTION_PAYMENT",
    user,
    counterparty: null,
    amount,
    status: "CAPTURED",
    provider: "MANUAL",
    subscription,
    contract: null,
    milestone: null,
    notes: DEMO_RECORD_NOTE,
    membership: { plan, introApplied },
    capturedAt: at,
  };
}

function buildMembership(rng: Random, user: WorldUser, pricing: PlatformPricing, anchor: Date): WorldSubscription | null {
  const latest = daysBefore(anchor, 1);
  const firstStart = minDate(addDays(user.createdAt, rng.float(0.01, 20)), latest);
  if (firstStart.getTime() <= user.createdAt.getTime()) return null;
  const plan: SubscriptionPlan = rng.chance(0.7) ? "MONTHLY" : "ANNUAL";
  const continuing = plan === "ANNUAL" || rng.chance(0.65);

  const subscription: WorldSubscription = {
    id: null,
    createdAt: firstStart,
    updatedAt: firstStart,
    user,
    plan,
    status: "ACTIVE",
    endedReason: null,
    priceApplied: 0,
    introApplied: false,
    currentPeriodStart: firstStart,
    currentPeriodEnd: firstStart,
    cancelAtPeriodEnd: false,
    cancelledAt: null,
    periodsPaid: 0,
    introPeriodsUsed: 0,
    transactions: [],
  };

  const months = PLAN_PERIOD_MONTHS[plan];
  let periodStart = firstStart;
  let paidAt = firstStart;
  let stopAfter = continuing ? Number.POSITIVE_INFINITY : rng.int(1, 6);
  for (let period = 0; period < 24; period += 1) {
    const quote = quotePlan(plan, pricing, subscription.introPeriodsUsed);
    const periodEnd = addCalendarMonthsIst(periodStart, months);
    const transaction = payment(user, subscription, plan, quote.price, quote.introApplies, paidAt);
    subscription.transactions.push(transaction);
    subscription.periodsPaid += 1;
    if (quote.introApplies) subscription.introPeriodsUsed += 1;
    subscription.priceApplied = quote.price;
    subscription.introApplied = quote.introApplies;
    subscription.currentPeriodStart = periodStart;
    subscription.currentPeriodEnd = periodEnd;
    subscription.updatedAt = paidAt;
    stopAfter -= 1;
    if (periodEnd.getTime() > anchor.getTime()) break;
    if (stopAfter <= 0) {
      subscription.status = "EXPIRED";
      subscription.endedReason = "EXPIRED";
      if (rng.chance(0.6)) {
        subscription.cancelAtPeriodEnd = true;
        subscription.cancelledAt = between(() => rng.next(), addMs(periodStart, HOUR_MS), addMs(periodEnd, -HOUR_MS));
      }
      subscription.updatedAt = minDate(addMs(periodEnd, rng.float(0.1, 6) * HOUR_MS), anchor);
      return subscription;
    }
    // Renewals are paid shortly before the period ends and extend it from its end.
    const renewalAt = addDays(periodEnd, -rng.float(0, 3));
    paidAt = minDate(maxDate(renewalAt, addMs(periodStart, HOUR_MS)), daysBefore(anchor, 0.05));
    periodStart = periodEnd;
  }

  if (rng.chance(0.1)) {
    subscription.cancelAtPeriodEnd = true;
    subscription.cancelledAt = between(() => rng.next(), addMs(subscription.updatedAt, HOUR_MS), daysBefore(anchor, 0.05));
    if (subscription.cancelledAt.getTime() <= subscription.updatedAt.getTime()) {
      subscription.cancelAtPeriodEnd = false;
      subscription.cancelledAt = null;
    } else {
      subscription.updatedAt = subscription.cancelledAt;
    }
  }
  return subscription;
}

export function buildMemberships(
  rng: Random,
  users: readonly WorldUser[],
  pricing: PlatformPricing,
  anchor: Date,
): { subscriptions: WorldSubscription[]; transactions: WorldTransaction[] } {
  const subscriptions: WorldSubscription[] = [];
  const transactions: WorldTransaction[] = [];
  for (const user of users) {
    if (user.showcase || user.existing) continue;
    const userRng = rng.fork(user.key);
    if (!userRng.chance(MEMBERSHIP_SHARE)) continue;
    const subscription = buildMembership(userRng, user, pricing, anchor);
    if (!subscription) continue;
    user.subscription = subscription;
    subscriptions.push(subscription);
    transactions.push(...subscription.transactions);
  }
  return { subscriptions, transactions };
}
