import { getViewer, type Actor } from "@/server/auth/viewer";
import { storeUpload, type FileRefDTO, type UploadPurpose } from "@/server/storage";
import { createCategory, createSkill } from "../../factories";
import { fileOf, PNG_BYTES } from "../../unit/auth/file-fixtures";
import { createPasswordUser, signIn, type PasswordUser } from "../auth/helpers";

/** Shared setup for the F3 profile, portfolio and settings integration tests. */

type PasswordUserOptions = NonNullable<Parameters<typeof createPasswordUser>[0]>;

/**
 * A real account signed in through Better Auth. Members by default, like the
 * factories; pass `membership: "none"` to prove an action is membership-exempt.
 */
export async function signedIn(options: PasswordUserOptions = {}): Promise<PasswordUser> {
  const user = await createPasswordUser(options);
  await signIn(user.email);
  return user;
}

/** The Actor the signed-in request resolves to. */
export async function currentActor(): Promise<Actor> {
  const viewer = await getViewer();
  if (!viewer) throw new Error("No one is signed in");
  return { ...viewer, supportView: null };
}

/** A small PNG uploaded by the signed-in account. */
export async function uploadPicture(purpose: UploadPurpose, name = "picture.png"): Promise<FileRefDTO> {
  return storeUpload(await currentActor(), purpose, fileOf(PNG_BYTES, name, "image/png"));
}

/** An active category with `skillCount` active skills. */
export async function taxonomy(skillCount = 5): Promise<{ categoryId: string; skillIds: string[] }> {
  const category = await createCategory();
  const skills = await Promise.all(Array.from({ length: skillCount }, () => createSkill({ category: category._id })));
  return { categoryId: category._id.toHexString(), skillIds: skills.map((skill) => skill._id.toHexString()) };
}

export const LONG_BIO =
  "I design and build web applications for small product teams, from the first sketch to a stable release. " +
  "Most of my work is React and Next.js on the front end with Node.js services and MongoDB behind them.";
