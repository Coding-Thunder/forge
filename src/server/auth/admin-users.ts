import "server-only";
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from "@/lib/validation/auth";
import { connectDB } from "@/server/db/connect";
import { isObjectIdString } from "@/server/db/dto";
import { ConflictError, ValidationError } from "@/server/errors";
import { logger } from "@/server/logger";
import { UserModel } from "@/server/models/user";
import { getAuth } from "./auth";
import { isAdminRole, type Role } from "./rbac";

/**
 * Server-side account management that bypasses the public sign-up flow:
 * the admin bootstrap script and the demo showcase accounts (F10) create
 * credential users here; admin actions (F8) revoke sessions here.
 */

export interface CreateCredentialUserInput {
  email: string;
  fullName: string;
  password: string;
  role: Role | null;
  emailVerified: boolean;
  isDemo: boolean;
  /** Labelled demo account that may sign in while `features.showcaseLogins` is on. Defaults to `isDemo`. */
  isShowcase?: boolean;
  /** Demo batch id for demo accounts (F10). */
  demoBatchId?: string | null;
  /** Mark onboarding complete. Defaults to true for admins and for accounts created with a role. */
  onboardingCompleted?: boolean;
}

export interface CreatedCredentialUser {
  userId: string;
  username: string | null;
}

/**
 * Creates a user with an email + password credential through Better Auth's
 * internal adapter (same hashing, hooks and collections as sign-up).
 * Throws ConflictError when the email is taken and ValidationError for a
 * password outside 10–128 characters.
 */
export async function createCredentialUser(input: CreateCredentialUserInput): Promise<CreatedCredentialUser> {
  const email = input.email.trim().toLowerCase();
  const fullName = input.fullName.trim();
  if (!email.includes("@")) throw new ValidationError("Enter a valid email address.", { email: ["Enter a valid email address."] });
  if (fullName.length < 2) throw new ValidationError("Enter the person's name.", { fullName: ["Enter the person's name."] });
  if (input.password.length < PASSWORD_MIN_LENGTH || input.password.length > PASSWORD_MAX_LENGTH) {
    throw new ValidationError("Choose a different password.", {
      password: [`Use ${PASSWORD_MIN_LENGTH} to ${PASSWORD_MAX_LENGTH} characters.`],
    });
  }

  await connectDB();
  if (await UserModel.exists({ email })) throw new ConflictError("An account with this email already exists.");

  const context = await (await getAuth()).$context;
  const passwordHash = await context.password.hash(input.password);
  const user = await context.internalAdapter.createUser(
    {
      email,
      name: fullName,
      image: null,
      emailVerified: input.emailVerified,
      role: input.role,
      status: "ACTIVE",
      isDemo: input.isDemo,
      isShowcase: input.isShowcase ?? input.isDemo,
    },
    { method: "email-password" },
  );

  try {
    await context.internalAdapter.linkAccount({
      userId: user.id,
      providerId: "credential",
      accountId: user.id,
      password: passwordHash,
    });
  } catch (error) {
    // Do not leave a user without a credential behind.
    await UserModel.deleteOne({ _id: user.id });
    throw error;
  }

  const completed = input.onboardingCompleted ?? (isAdminRole(input.role) || input.role !== null);
  await UserModel.updateOne(
    { _id: user.id },
    {
      $set: {
        onboarding: completed ? { step: 10, completedAt: new Date() } : { step: input.role ? 3 : 2, completedAt: null },
        ...(input.demoBatchId ? { demoBatchId: input.demoBatchId } : {}),
      },
      $addToSet: { authProviders: "credential" },
    },
  );

  const saved = await UserModel.findById(user.id).select({ username: 1 }).lean();
  logger.info("auth.credential_user_created", { userId: user.id, role: input.role, isDemo: input.isDemo });
  return { userId: user.id, username: saved?.username ?? null };
}

/** Signs a user out everywhere (suspension, ban, admin password actions). */
export async function revokeUserSessions(userId: string): Promise<void> {
  if (!isObjectIdString(userId)) return;
  const context = await (await getAuth()).$context;
  await context.internalAdapter.deleteUserSessions(userId);
}
