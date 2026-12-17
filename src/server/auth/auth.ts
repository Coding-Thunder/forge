import "server-only";
import { betterAuth } from "better-auth/minimal";
import { mongodbAdapter } from "better-auth/adapters/mongodb";
import { APIError } from "better-auth/api";
import { nextCookies } from "better-auth/next-js";
import type { MongoClient } from "mongodb";
import { absoluteUrl, env, isEmailDeliveryEnabled } from "@/lib/env";
import { ROLES } from "@/lib/domain/enums";
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from "@/lib/validation/auth";
import { recordAuditBestEffort } from "@/server/audit";
import { authDatabaseOf, connectDB, getAuthMongoClient } from "@/server/db/connect";
import { isObjectIdString } from "@/server/db/dto";
import { emailTemplates, sendEmail } from "@/server/email";
import { logger } from "@/server/logger";
import { DEFAULT_NOTIFICATION_PREFS, UserModel } from "@/server/models/user";
import { recomputeProfileCompletion } from "@/server/services/profile/completion";
import { getPlatformSettings } from "@/server/services/settings";
import { isAdminRole, type Role } from "./rbac";
import { generateUniqueUsername } from "./username";

/**
 * Better Auth (docs/ARCHITECTURE.md §10), created lazily by `getAuth()` so
 * importing this module never needs runtime configuration (`next build`).
 * `getAuth()` is the only way to reach Better Auth, and it hands out the
 * instance only after its database client passed the production-data checks
 * (§27, `getAuthMongoClient()`), so every entry point (route handler, server
 * actions, admin tools, scripts) is covered.
 *
 * - Email + password with verification and password reset; database sessions
 *   in MongoDB (`users`, `sessions`, `accounts`, `verifications`).
 * - `role`, `status`, `isDemo`, `username`, `isShowcase` and `deletedAt` are
 *   additional user fields with `input: false`: sign-up can never set them.
 * - Hooks: a generated username on create; application defaults right after
 *   the user is committed; sessions are refused for accounts that are not
 *   ACTIVE, deleted, or demo accounts (except showcase accounts while
 *   `features.showcaseLogins` is on).
 * - The browser never calls the sign-in/sign-up/reset/change endpoints over
 *   HTTP (they are disabled in the router): the server actions in
 *   `src/server/actions/auth.ts` call `(await getAuth()).api.*` so rate limits, audit
 *   logging and redirects stay on the server. The HTTP handler still serves
 *   the email links (`/verify-email`, `/reset-password/:token`), session
 *   reads and sign-out.
 */

/** Where the email verification link lands (F3's page reads `?status` / `?error`). */
export const VERIFY_EMAIL_CALLBACK_PATH = "/verify-email?status=verified";
/** Where the password reset link lands with `?token=` or `?error=INVALID_TOKEN`. */
export const RESET_PASSWORD_PAGE_PATH = "/reset-password";

export const SESSION_COOKIE_PREFIX = "forge";

const SESSION_EXPIRES_IN_SEC = 60 * 60 * 24 * 7;
const SESSION_UPDATE_AGE_SEC = 60 * 60 * 24;

/** HTTP endpoints that only server actions may use (direct `auth.api` calls are unaffected). */
const SERVER_ONLY_PATHS = [
  "/sign-up/email",
  "/sign-in/email",
  "/sign-in/social",
  "/request-password-reset",
  "/reset-password",
  "/send-verification-email",
  "/change-password",
  "/change-email",
  "/update-user",
  "/update-session",
  "/delete-user",
  "/delete-user/callback",
  "/verify-password",
  "/list-sessions",
  "/revoke-session",
  "/revoke-sessions",
  "/revoke-other-sessions",
  "/link-social",
  "/list-accounts",
  "/unlink-account",
  "/refresh-token",
  "/get-access-token",
  "/account-info",
];

export type SignInBlockCode =
  | "ACCOUNT_SUSPENDED"
  | "ACCOUNT_BANNED"
  | "ACCOUNT_DEACTIVATED"
  | "ACCOUNT_DELETED"
  | "DEMO_LOGIN_DISABLED";

const SIGN_IN_BLOCK_MESSAGES: Record<SignInBlockCode, string> = {
  ACCOUNT_SUSPENDED: "This account is suspended. Contact support if you think this is a mistake.",
  ACCOUNT_BANNED: "This account has been closed for violating the terms of use.",
  ACCOUNT_DEACTIVATED: "This account is deactivated. Contact support to reactivate it.",
  ACCOUNT_DELETED: "This account no longer exists.",
  DEMO_LOGIN_DISABLED: "Sample accounts can't sign in right now.",
};

export function signInBlockMessage(code: string): string | null {
  return code in SIGN_IN_BLOCK_MESSAGES ? SIGN_IN_BLOCK_MESSAGES[code as SignInBlockCode] : null;
}

/** The user fields that decide whether a session may be created (read loosely: Better Auth and lean Mongoose shapes differ). */
type SignInSubject = Record<string, unknown>;

/** Why a user may not hold a session, or null when they may. */
export async function signInBlockReason(user: SignInSubject): Promise<SignInBlockCode | null> {
  if (user.deletedAt) return "ACCOUNT_DELETED";
  if (user.status === "SUSPENDED") return "ACCOUNT_SUSPENDED";
  if (user.status === "BANNED") return "ACCOUNT_BANNED";
  if (user.status === "DEACTIVATED") return "ACCOUNT_DEACTIVATED";
  if (user.status !== undefined && user.status !== null && user.status !== "ACTIVE") return "ACCOUNT_DEACTIVATED";
  if (user.isDemo === true) {
    if (user.isShowcase !== true) return "DEMO_LOGIN_DISABLED";
    const settings = await getPlatformSettings();
    if (!settings.features.showcaseLogins) return "DEMO_LOGIN_DISABLED";
  }
  return null;
}

/** Application fields Better Auth does not write (its inserts bypass Mongoose defaults). */
async function initialiseApplicationFields(userId: string, role: Role | null): Promise<void> {
  if (!isObjectIdString(userId)) return;
  await connectDB();
  const adminAccount = isAdminRole(role);
  await UserModel.updateOne(
    { _id: userId, onboarding: { $exists: false } },
    {
      $set: {
        onboarding: adminAccount ? { step: 10, completedAt: new Date() } : { step: 2, completedAt: null },
        notificationPrefs: { ...DEFAULT_NOTIFICATION_PREFS },
        profileCompletion: 0,
        lastActiveAt: null,
        subscription: null,
        statusReason: null,
        deletedAt: null,
        demoBatchId: null,
      },
    },
  );
}

async function findSignInSubject(userId: string): Promise<SignInSubject | null> {
  if (!isObjectIdString(userId)) return null;
  await connectDB();
  const user = await UserModel.findById(userId).select({ status: 1, deletedAt: 1, isDemo: 1, isShowcase: 1 }).lean();
  return user ? { status: user.status, deletedAt: user.deletedAt, isDemo: user.isDemo, isShowcase: user.isShowcase } : null;
}

function readString(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function readRole(value: unknown): Role | null {
  return typeof value === "string" && (ROLES as readonly string[]).includes(value) ? (value as Role) : null;
}

function createAuth(client: MongoClient) {
  const settings = env();
  const appOrigin = new URL(settings.APP_URL).origin;

  return betterAuth({
    appName: "FORGE",
    baseURL: settings.APP_URL,
    secret: settings.BETTER_AUTH_SECRET,
    trustedOrigins: [appOrigin],
    database: mongodbAdapter(authDatabaseOf(client), { client, usePlural: true }),
    emailAndPassword: {
      enabled: true,
      minPasswordLength: PASSWORD_MIN_LENGTH,
      maxPasswordLength: PASSWORD_MAX_LENGTH,
      autoSignIn: true,
      requireEmailVerification: false,
      resetPasswordTokenExpiresIn: 3600,
      revokeSessionsOnPasswordReset: true,
      sendResetPassword: async ({ user, url }) => {
        const message = emailTemplates.resetPassword({ name: user.name, url });
        await sendEmail({ to: user.email, ...message, category: "AUTH" });
      },
      onPasswordReset: async ({ user }) => {
        await recordAuditBestEffort({
          actor: { id: user.id, role: readRole((user as Record<string, unknown>).role) },
          action: "auth.password_reset",
          targetType: "user",
          targetId: user.id,
          targetUserId: user.id,
        });
      },
    },
    emailVerification: {
      // Without email (EMAIL_TRANSPORT=none) no link is created at sign-up;
      // verification is then not required (viewer.ts, docs/ARCHITECTURE.md §19).
      sendOnSignUp: isEmailDeliveryEnabled(),
      autoSignInAfterVerification: true,
      expiresIn: 60 * 60 * 24,
      sendVerificationEmail: async ({ user, url }) => {
        const message = emailTemplates.verifyEmail({ name: user.name, url });
        await sendEmail({ to: user.email, ...message, category: "AUTH" });
      },
      afterEmailVerification: async (user) => {
        const message = emailTemplates.welcome({ name: user.name, url: absoluteUrl("/onboarding") });
        await sendEmail({ to: user.email, ...message, category: "ACCOUNT" });
        // A verified email is a profile-completion item; keep the stored percentage in step.
        try {
          await recomputeProfileCompletion(user.id);
        } catch (error) {
          logger.error("auth.profile_completion_failed", { error, userId: user.id });
        }
        await recordAuditBestEffort({
          actor: { id: user.id, role: readRole((user as Record<string, unknown>).role) },
          action: "auth.email_verified",
          targetType: "user",
          targetId: user.id,
          targetUserId: user.id,
        });
      },
    },
    user: {
      fields: { name: "fullName", image: "avatar" },
      additionalFields: {
        role: { type: [...ROLES], required: false, input: false, defaultValue: null },
        status: { type: "string", required: false, input: false, defaultValue: "ACTIVE" },
        isDemo: { type: "boolean", required: false, input: false, defaultValue: false },
        username: { type: "string", required: false, input: false, defaultValue: null },
        isShowcase: { type: "boolean", required: false, input: false, returned: false, defaultValue: false },
        deletedAt: { type: "date", required: false, input: false, returned: false },
      },
    },
    session: {
      expiresIn: SESSION_EXPIRES_IN_SEC,
      updateAge: SESSION_UPDATE_AGE_SEC,
      cookieCache: { enabled: true, maxAge: 300 },
    },
    advanced: {
      cookiePrefix: SESSION_COOKIE_PREFIX,
      useSecureCookies: settings.APP_URL.startsWith("https://"),
      database: { validateSchema: false },
      // CLIENT_IP_HEADER (set by the hosting platform on every request): the
      // only source of the client IP for Better Auth's rate limits, so a
      // client-sent X-Forwarded-For is ignored. Unset: Better Auth's default
      // (a single-address X-Forwarded-For).
      ...(settings.CLIENT_IP_HEADER ? { ipAddress: { ipAddressHeaders: [settings.CLIENT_IP_HEADER] } } : {}),
    },
    rateLimit: {
      enabled: true,
      storage: "database",
      window: 60,
      max: 100,
      customRules: {
        "/sign-in/email": { window: 60, max: 5 },
        "/sign-up/email": { window: 3600, max: 10 },
        "/request-password-reset": { window: 3600, max: 5 },
        "/send-verification-email": { window: 3600, max: 5 },
      },
    },
    disabledPaths: SERVER_ONLY_PATHS,
    telemetry: { enabled: false },
    logger: {
      level: "warn",
      log: (level, message, ...args) => {
        const data = { message, ...(args.length > 0 ? { details: args } : {}) };
        if (level === "error") logger.error("auth.better_auth", data);
        else if (level === "warn") logger.warn("auth.better_auth", data);
        else if (level === "info") logger.info("auth.better_auth", data);
        else logger.debug("auth.better_auth", data);
      },
    },
    databaseHooks: {
      user: {
        create: {
          before: async (user) => {
            if (readString(user.username)) return;
            const username = await generateUniqueUsername(user.name, user.email);
            return { data: { username } };
          },
          after: async (user) => {
            try {
              await initialiseApplicationFields(user.id, readRole(user.role));
            } catch (error) {
              logger.error("auth.user_defaults_failed", { userId: user.id, error });
            }
          },
        },
      },
      account: {
        create: {
          after: async (account) => {
            try {
              if (!isObjectIdString(account.userId)) return;
              await connectDB();
              await UserModel.updateOne({ _id: account.userId }, { $addToSet: { authProviders: account.providerId } });
            } catch (error) {
              logger.error("auth.auth_provider_update_failed", { userId: account.userId, error });
            }
          },
        },
      },
      session: {
        create: {
          before: async (session, context) => {
            // Inside an endpoint the lookup goes through Better Auth's adapter, which
            // sees the uncommitted user during the sign-up transaction.
            const user: SignInSubject | null = context
              ? await context.context.internalAdapter.findUserById(session.userId)
              : await findSignInSubject(session.userId);
            if (!user) throw new APIError("UNAUTHORIZED", { code: "USER_NOT_FOUND", message: "This account no longer exists." });
            const blocked = await signInBlockReason(user);
            if (blocked) throw new APIError("FORBIDDEN", { code: blocked, message: SIGN_IN_BLOCK_MESSAGES[blocked] });
          },
        },
      },
    },
    plugins: [nextCookies()],
  });
}

export type ForgeAuth = ReturnType<typeof createAuth>;

let authInstance: { auth: ForgeAuth; client: MongoClient } | null = null;

/**
 * The Better Auth instance (created on first use). Rejects with
 * `ProductionSafetyError` when this process must not use the configured
 * database (§27): a remote database outside a real production server, or a
 * database marked "production" in development, tests or a local production
 * build. It is created again when the database client was replaced
 * (`disconnectDB()` and a new connection, as scripts and tests do), so it
 * never keeps using a closed client.
 */
export async function getAuth(): Promise<ForgeAuth> {
  const client = await getAuthMongoClient();
  if (authInstance?.client !== client) authInstance = { auth: createAuth(client), client };
  return authInstance.auth;
}
