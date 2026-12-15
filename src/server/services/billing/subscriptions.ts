import "server-only";
import { absoluteUrl, isPaymentsConfigured } from "@/lib/env";
import { SUBSCRIPTION_PLAN_LABELS } from "@/lib/domain/enums";
import { formatDate } from "@/lib/format";
import { countedMembershipEnvironments, PENDING_CHECKOUT_WINDOW_MS, RENEWAL_REMINDER_WINDOW_MS } from "@/server/billing/entitlements";
import { connectDB } from "@/server/db/connect";
import { withTransaction } from "@/server/db/transaction";
import { emailTemplates, queueEmail } from "@/server/email";
import { logger } from "@/server/logger";
import { SubscriptionModel } from "@/server/models/subscription";
import { TransactionModel } from "@/server/models/transaction";
import { UserModel } from "@/server/models/user";
import { notify } from "@/server/notifications";
import { billingPathFor } from "./shared";

/**
 * Membership lifecycle jobs (docs/ARCHITECTURE.md §18, §22), run by the
 * maintenance cron (`/api/cron/maintenance`, `pnpm maintenance:run`). Each is
 * idempotent: conditional updates make a second run (or two overlapping runs)
 * change and notify nothing twice.
 */

const BATCH_SIZE = 200;
export const STALE_CHECKOUT_REASON = "Checkout expired";

/** ACTIVE real memberships whose period ended: EXPIRED (endedReason EXPIRED), notified once. Returns how many. */
export async function expireDueSubscriptions(now: Date = new Date()): Promise<number> {
  await connectDB();
  let expired = 0;
  for (;;) {
    const due = await SubscriptionModel.find({ status: "ACTIVE", isDemo: false, currentPeriodEnd: { $lte: now } })
      .select({ _id: 1, user: 1, currentPeriodEnd: 1 })
      .limit(BATCH_SIZE)
      .lean();
    if (due.length === 0) break;
    for (const subscription of due) {
      const changed = await withTransaction(async (session) => {
        const updated = await SubscriptionModel.findOneAndUpdate(
          { _id: subscription._id, status: "ACTIVE", currentPeriodEnd: { $lte: now } },
          { $set: { status: "EXPIRED", endedReason: "EXPIRED", cancelAtPeriodEnd: false } },
          { session, returnDocument: "after" },
        ).lean();
        if (!updated) return false;
        const user = await UserModel.findById(updated.user).select({ role: 1, deletedAt: 1 }).session(session).lean();
        if (!user || user.deletedAt) return true;
        await notify({
          userId: updated.user.toHexString(),
          type: "SUBSCRIPTION_EXPIRED",
          title: "Your FORGE membership has ended",
          body: `Your ${updated.source === "COMPLIMENTARY" ? "complimentary membership" : "membership"} ended on ${formatDate(updated.currentPeriodEnd ?? now)}. Your profile and history stay in your account. ${isPaymentsConfigured() ? "Renew any time to use the marketplace again." : "Membership checkout is not open yet, so renewal opens once payments do."}`,
          link: "/membership",
          email: { subject: "Your FORGE membership has ended", category: "BILLING" },
          session,
        });
        return true;
      });
      if (changed) expired += 1;
    }
    if (due.length < BATCH_SIZE) break;
  }
  if (expired > 0) logger.info("billing.subscriptions_expired", { count: expired });
  return expired;
}

/**
 * Renewal reminders: ACTIVE real memberships ending within 3 days, not set to
 * cancel, one reminder per period (`renewalReminderFor` records the period
 * end it was sent for). In-app notification plus the reminder email.
 */
export async function sendRenewalReminders(now: Date = new Date()): Promise<number> {
  await connectDB();
  const horizon = new Date(now.getTime() + RENEWAL_REMINDER_WINDOW_MS);
  const due = await SubscriptionModel.find({
    status: "ACTIVE",
    isDemo: false,
    cancelAtPeriodEnd: false,
    environment: { $in: countedMembershipEnvironments() },
    currentPeriodEnd: { $gt: now, $lte: horizon },
  })
    .select({ _id: 1, user: 1, plan: 1, currentPeriodEnd: 1, renewalReminderFor: 1 })
    .lean();
  let sent = 0;
  for (const subscription of due) {
    const periodEnd = subscription.currentPeriodEnd;
    if (!periodEnd) continue;
    if (subscription.renewalReminderFor && subscription.renewalReminderFor.getTime() === periodEnd.getTime()) continue;
    const changed = await withTransaction(async (session) => {
      const claimed = await SubscriptionModel.findOneAndUpdate(
        {
          _id: subscription._id,
          status: "ACTIVE",
          cancelAtPeriodEnd: false,
          currentPeriodEnd: periodEnd,
          renewalReminderFor: { $ne: periodEnd },
        },
        { $set: { renewalReminderFor: periodEnd } },
        { session, returnDocument: "after" },
      ).lean();
      if (!claimed) return false;
      const user = await UserModel.findById(claimed.user)
        .select({ fullName: 1, email: 1, role: 1, deletedAt: 1 })
        .session(session)
        .lean();
      if (!user || user.deletedAt) return true;
      const planLabel = SUBSCRIPTION_PLAN_LABELS[claimed.plan];
      const checkoutOpen = isPaymentsConfigured();
      const renewPath = `${billingPathFor(user.role)}?plan=${claimed.plan}`;
      await notify({
        userId: claimed.user.toHexString(),
        type: "SUBSCRIPTION_EXPIRING",
        title: "Your membership ends soon",
        body: `Your ${planLabel.toLowerCase()} ends on ${formatDate(periodEnd)}. ${checkoutOpen ? "FORGE never charges you automatically: renew before then to keep using the marketplace." : "FORGE never charges you automatically. Membership checkout is not open yet, so renewal opens once payments do."}`,
        link: renewPath,
        email: false,
        session,
      });
      const reminder = emailTemplates.renewalReminder({
        name: user.fullName,
        planLabel,
        periodEnd,
        renewUrl: absoluteUrl(renewPath),
        checkoutOpen,
      });
      await queueEmail({ to: user.email, ...reminder, category: "BILLING" }, session);
      return true;
    });
    if (changed) sent += 1;
  }
  if (sent > 0) logger.info("billing.renewal_reminders_sent", { count: sent });
  return sent;
}

/**
 * CREATED genuine Razorpay checkouts older than 24 hours become FAILED
 * ("Checkout expired"). Returns how many. Sample records never reach Razorpay;
 * `isDemo: false` keeps them out by rule as well (§17).
 */
export async function failStaleCheckouts(now: Date = new Date()): Promise<number> {
  await connectDB();
  const cutoff = new Date(now.getTime() - PENDING_CHECKOUT_WINDOW_MS);
  const stale = await TransactionModel.find({ status: "CREATED", provider: "RAZORPAY", isDemo: false, createdAt: { $lte: cutoff } })
    .select({ _id: 1, kind: 1, refs: 1 })
    .limit(1000)
    .lean();
  let failed = 0;
  for (const tx of stale) {
    const changed = await withTransaction(async (session) => {
      const updated = await TransactionModel.findOneAndUpdate(
        { _id: tx._id, status: "CREATED" },
        { $set: { status: "FAILED", failureReason: STALE_CHECKOUT_REASON } },
        { session, returnDocument: "after" },
      ).lean();
      if (!updated) return false;
      if (updated.kind === "SUBSCRIPTION_PAYMENT" && updated.refs.subscription) {
        const stillOpen = await TransactionModel.exists({
          "refs.subscription": updated.refs.subscription,
          status: { $in: ["CREATED", "PENDING"] },
        }).session(session);
        if (!stillOpen) {
          await SubscriptionModel.updateOne(
            { _id: updated.refs.subscription, status: "PENDING" },
            { $set: { status: "FAILED" } },
            { session: session ?? undefined },
          );
        }
      }
      return true;
    });
    if (changed) failed += 1;
  }
  if (failed > 0) logger.info("billing.stale_checkouts_failed", { count: failed });
  return failed;
}
