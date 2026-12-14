import "server-only";
import type { ContractStatus } from "@/lib/domain/enums";
import type { UpdateAccount } from "@/lib/validation/account";
import { recordAudit } from "@/server/audit";
import { revokeUserSessions } from "@/server/auth/admin-users";
import type { Actor } from "@/server/auth/viewer";
import { connectDB } from "@/server/db/connect";
import { toObjectId } from "@/server/db/dto";
import { withTransaction } from "@/server/db/transaction";
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from "@/server/errors";
import { logger } from "@/server/logger";
import { ContractModel } from "@/server/models/contract";
import { UserModel } from "@/server/models/user";
import { publicListingsChanged, retireUserListings } from "@/server/services/jobs/service";
import { assertCanEditOwnAccount } from "./shared";
import { assertUsernameFree, withUsernameConflictAsValidation } from "./username";

/**
 * Account settings (F3): name and username, email notification preferences
 * and self-service deactivation. The password change is A2's
 * `changePasswordAction`.
 */

/** Contracts that keep an account from being deactivated. */
export const OPEN_CONTRACT_STATUSES: readonly ContractStatus[] = ["PENDING_ACCEPTANCE", "ACTIVE", "DISPUTED"];

function assertMarketplaceAccount(actor: Actor): void {
  if (actor.role !== "FREELANCER" && actor.role !== "CLIENT") {
    throw new ForbiddenError("Staff accounts are managed by a super admin.");
  }
}

/** Updates the actor's name and username (unique; reserved names are refused by the schema). */
export async function updateAccountBasics(actor: Actor, input: UpdateAccount): Promise<{ fullName: string; username: string }> {
  assertCanEditOwnAccount(actor);
  assertMarketplaceAccount(actor);
  await connectDB();
  const before = await UserModel.findById(toObjectId(actor.id)).select({ username: 1 }).lean();
  if (!before) throw new NotFoundError("Account not found.");
  await withUsernameConflictAsValidation(() =>
    withTransaction(async (session) => {
      await assertUsernameFree(actor.id, input.username, session);
      await UserModel.updateOne(
        { _id: toObjectId(actor.id) },
        { $set: { fullName: input.fullName, username: input.username } },
        { runValidators: true, session: session ?? undefined },
      );
      if (before.username !== input.username) {
        await recordAudit({
          actor,
          action: "account.username_changed",
          targetType: "user",
          targetId: actor.id,
          targetUserId: actor.id,
          metadata: { from: before.username ?? null, to: input.username },
          session,
        });
      }
    }),
  );
  return { fullName: input.fullName, username: input.username };
}

export async function updateNotificationPrefs(
  actor: Actor,
  prefs: { emailMessages: boolean; emailProposals: boolean; emailContracts: boolean; emailMarketing: boolean },
): Promise<typeof prefs> {
  assertCanEditOwnAccount(actor);
  await connectDB();
  const result = await UserModel.updateOne(
    { _id: toObjectId(actor.id) },
    {
      $set: {
        "notificationPrefs.emailMessages": prefs.emailMessages,
        "notificationPrefs.emailProposals": prefs.emailProposals,
        "notificationPrefs.emailContracts": prefs.emailContracts,
        "notificationPrefs.emailMarketing": prefs.emailMarketing,
      },
    },
  );
  if (result.matchedCount === 0) throw new NotFoundError("Account not found.");
  return prefs;
}

/**
 * Deactivates the actor's own account: refused while a contract is pending,
 * active or disputed. Closes their listings (F4's `retireUserListings` with
 * CLOSE: open, paused and draft jobs closed, open proposals withdrawn,
 * pending invitations declined), sets the status to DEACTIVATED and signs
 * the account out everywhere. Reactivation goes through support.
 */
export async function deactivateAccount(actor: Actor, input: { confirmUsername: string }): Promise<{ deactivated: true }> {
  assertCanEditOwnAccount(actor);
  assertMarketplaceAccount(actor);
  await connectDB();
  const userId = toObjectId(actor.id);
  const user = await UserModel.findById(userId).select({ username: 1, status: 1 }).lean();
  if (!user) throw new NotFoundError("Account not found.");
  if (!user.username || input.confirmUsername.trim().toLowerCase() !== user.username) {
    throw new ValidationError(undefined, { confirmUsername: ["Type your username exactly as shown."] });
  }
  if (user.status !== "ACTIVE") throw new ConflictError("This account is not active.");

  const openContract = await ContractModel.exists({
    $or: [{ client: userId }, { freelancer: userId }],
    status: { $in: OPEN_CONTRACT_STATUSES },
  });
  if (openContract) {
    throw new ConflictError(
      "You have contracts that are pending, active or in dispute. Complete, cancel or resolve them before you deactivate your account.",
    );
  }

  await withTransaction(async (session) => {
    await retireUserListings(actor.id, "CLOSE", session);
    const updated = await UserModel.findOneAndUpdate(
      { _id: userId, status: "ACTIVE" },
      { $set: { status: "DEACTIVATED", statusReason: "Deactivated by the account owner." } },
      { session },
    );
    if (!updated) throw new ConflictError("This account changed a moment ago. Refresh and try again.");
    await recordAudit({
      actor,
      action: "account.deactivated",
      targetType: "user",
      targetId: actor.id,
      targetUserId: actor.id,
      metadata: { by: "self" },
      session,
    });
  });

  publicListingsChanged();
  await revokeUserSessions(actor.id);
  logger.info("account.deactivated", { userId: actor.id });
  return { deactivated: true };
}
