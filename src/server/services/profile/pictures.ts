import "server-only";
import type { ClientSession } from "mongoose";
import type { UploadPurpose } from "@/lib/domain/enums";
import type { Actor } from "@/server/auth/viewer";
import { connectDB } from "@/server/db/connect";
import { toObjectId } from "@/server/db/dto";
import { withTransaction } from "@/server/db/transaction";
import { ClientProfileModel } from "@/server/models/client-profile";
import { UserModel } from "@/server/models/user";
import { attachFileContext, getOwnedFileRefs, type FileRefDTO } from "@/server/storage";
import { recomputeProfileCompletion } from "./completion";
import { assertCanEditOwnAccount, assertClient } from "./shared";

/**
 * Profile pictures (F3): the personal avatar (`user.avatar`, AVATAR uploads)
 * and the client's company logo (`clientProfile.logo`, COMPANY_LOGO uploads).
 * The browser uploads first; these functions check that the file belongs to
 * the actor and was uploaded for that purpose, then store its public URL and
 * record the PROFILE context on the file.
 */

/** The actor's own uploaded file for `purpose`, or null for "remove". ValidationError on `field` otherwise. */
export async function ownedPicture(
  actor: Pick<Actor, "id">,
  fileId: string | null,
  purpose: Extract<UploadPurpose, "AVATAR" | "COMPANY_LOGO">,
  field: string,
): Promise<FileRefDTO | null> {
  if (!fileId) return null;
  const [ref] = await getOwnedFileRefs(actor, [fileId], { purposes: [purpose], field });
  return ref ?? null;
}

/** Stores the avatar (or removes it with null) inside the caller's transaction. */
export async function applyAvatar(actor: Pick<Actor, "id">, ref: FileRefDTO | null, session: ClientSession | null): Promise<void> {
  await UserModel.updateOne({ _id: toObjectId(actor.id) }, { $set: { avatar: ref?.url ?? null } }, { session: session ?? undefined });
  if (ref) await attachFileContext(actor, [ref.file], { type: "PROFILE", id: actor.id }, session);
}

/** Stores the company logo (or removes it with null) inside the caller's transaction. */
export async function applyCompanyLogo(
  actor: Pick<Actor, "id" | "isDemo">,
  ref: FileRefDTO | null,
  session: ClientSession | null,
): Promise<void> {
  await ClientProfileModel.updateOne(
    { user: toObjectId(actor.id) },
    { $set: { logo: ref?.url ?? null }, $setOnInsert: { isDemo: actor.isDemo } },
    { upsert: true, setDefaultsOnInsert: true, session: session ?? undefined },
  );
  if (ref) await attachFileContext(actor, [ref.file], { type: "PROFILE", id: actor.id }, session);
}

/** Sets or removes the actor's own profile photo. */
export async function updateAvatar(actor: Actor, fileId: string | null): Promise<{ avatarUrl: string | null; profileCompletion: number }> {
  assertCanEditOwnAccount(actor);
  await connectDB();
  const ref = await ownedPicture(actor, fileId, "AVATAR", "fileId");
  const profileCompletion = await withTransaction(async (session) => {
    await applyAvatar(actor, ref, session);
    return recomputeProfileCompletion(actor.id, session);
  });
  return { avatarUrl: ref?.url ?? null, profileCompletion };
}

/** Sets or removes the client's company logo. */
export async function updateCompanyLogo(actor: Actor, fileId: string | null): Promise<{ logoUrl: string | null; profileCompletion: number }> {
  assertCanEditOwnAccount(actor);
  assertClient(actor);
  await connectDB();
  const ref = await ownedPicture(actor, fileId, "COMPANY_LOGO", "fileId");
  const profileCompletion = await withTransaction(async (session) => {
    await applyCompanyLogo(actor, ref, session);
    return recomputeProfileCompletion(actor.id, session);
  });
  return { logoUrl: ref?.url ?? null, profileCompletion };
}
