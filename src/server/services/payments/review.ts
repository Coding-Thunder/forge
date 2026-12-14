import "server-only";
import { recordAudit } from "@/server/audit";
import { can } from "@/server/auth/rbac";
import type { Actor } from "@/server/auth/viewer";
import { connectDB } from "@/server/db/connect";
import { isObjectIdString, toId, toObjectId } from "@/server/db/dto";
import { withTransaction } from "@/server/db/transaction";
import { ConflictError, ForbiddenError, NotFoundError } from "@/server/errors";
import { TransactionModel } from "@/server/models/transaction";

/**
 * Payments flagged for an admin's review (docs/ARCHITECTURE.md §21): a
 * captured membership payment for a checkout that had been replaced or had
 * expired, or whose introductory price or renewal window no longer held when
 * it was fulfilled. The member keeps the period they paid for; the admin
 * looks at it, refunds it from the payment drawer if that is the right call
 * (a separate, explicit action), and marks it reviewed. admin.payments.manage,
 * audited.
 */
export async function markPaymentReviewed(actor: Actor, transactionId: string): Promise<void> {
  if (!can(actor.role, "admin.payments.manage")) throw new ForbiddenError();
  if (!isObjectIdString(transactionId)) throw new NotFoundError("Payment not found.");
  await connectDB();
  const now = new Date();
  await withTransaction(async (session) => {
    const reviewed = await TransactionModel.findOneAndUpdate(
      { _id: toObjectId(transactionId), "review.flaggedAt": { $type: "date" }, "review.resolvedAt": null },
      { $set: { "review.resolvedAt": now, "review.resolvedBy": toObjectId(actor.id) } },
      { session: session ?? undefined, returnDocument: "after" },
    ).lean();
    if (!reviewed) {
      const existing = await TransactionModel.findById(transactionId).select({ review: 1 }).session(session).lean();
      if (!existing) throw new NotFoundError("Payment not found.");
      throw new ConflictError(existing.review?.resolvedAt ? "This payment has already been reviewed." : "This payment is not flagged for review.");
    }
    await recordAudit({
      actor,
      action: "payments.review_resolved",
      targetType: "transaction",
      targetId: transactionId,
      targetUserId: toId(reviewed.user),
      metadata: { reasons: reviewed.review?.reasons ?? [], status: reviewed.status, amount: reviewed.amount },
      session,
    });
  });
}
