import "server-only";
import { Schema, type HydratedDocument, type Types } from "mongoose";
import { ACCOUNT_STATUSES, ROLES, type AccountStatus, type Role } from "@/lib/domain/enums";
import { demoFields, registerModel, softDeleteFields, type DemoAttrs, type SoftDeleteAttrs, type TimestampAttrs } from "./_shared";

/**
 * users: shared by Better Auth (model "user", plural collection) and the app.
 *
 * Better Auth writes `fullName` (its `name` field, mapped), `email`,
 * `emailVerified`, `avatar` (its `image` field, mapped), `createdAt`,
 * `updatedAt` and the additional fields `role`, `status`, `isDemo`,
 * `username` (all four `input: false`, so sign-up can never set them).
 * Better Auth inserts through the native driver, so Mongoose defaults do not
 * apply to its inserts: the `user.create.after` hook in
 * `src/server/auth/auth.ts` fills `onboarding`, `notificationPrefs` and the
 * other application fields right after the sign-up transaction commits.
 * Readers of lean documents should still tolerate a missing nested field.
 *
 * Password hashes live in the `accounts` collection, never here.
 *
 * `isShowcase` marks the few labelled demo accounts that may sign in (only
 * while `features.showcaseLogins` is on). It is set by
 * `createCredentialUser({ isDemo: true, ... })` and nothing else.
 *
 * Deletion policy: users are soft-deleted (`deletedAt`); a soft-deleted user
 * cannot sign in and is treated as signed out by `getViewer()`.
 *
 * Owner: A2 (auth and platform core).
 */

export interface NotificationPrefs {
  emailMessages: boolean;
  emailProposals: boolean;
  emailContracts: boolean;
  emailMarketing: boolean;
}

export const DEFAULT_NOTIFICATION_PREFS: NotificationPrefs = {
  emailMessages: true,
  emailProposals: true,
  emailContracts: true,
  emailMarketing: false,
};

export interface UserAttrs extends DemoAttrs, SoftDeleteAttrs, TimestampAttrs {
  fullName: string;
  email: string;
  emailVerified: boolean;
  avatar: string | null;
  username: string | null;
  role: Role | null;
  status: AccountStatus;
  statusReason?: string | null;
  authProviders: string[];
  lastActiveAt?: Date | null;
  profileCompletion: number;
  subscription?: Types.ObjectId | null;
  onboarding: { step: number; completedAt?: Date | null };
  notificationPrefs: NotificationPrefs;
  isShowcase: boolean;
}

export type UserDocument = HydratedDocument<UserAttrs>;

const userSchema = new Schema<UserAttrs>(
  {
    fullName: { type: String, required: true, trim: true, maxlength: 120 },
    email: { type: String, required: true, lowercase: true, trim: true, maxlength: 254 },
    emailVerified: { type: Boolean, default: false },
    avatar: { type: String, default: null, maxlength: 2048 },
    username: { type: String, default: null, lowercase: true, trim: true, maxlength: 30 },
    role: { type: String, enum: ROLES, default: null },
    status: { type: String, enum: ACCOUNT_STATUSES, default: "ACTIVE" },
    statusReason: { type: String, default: null, maxlength: 500 },
    authProviders: { type: [String], default: [] },
    lastActiveAt: { type: Date, default: null },
    profileCompletion: { type: Number, default: 0, min: 0, max: 100 },
    subscription: { type: Schema.Types.ObjectId, ref: "Subscription", default: null },
    onboarding: {
      step: { type: Number, default: 1, min: 1, max: 10 },
      completedAt: { type: Date, default: null },
    },
    notificationPrefs: {
      emailMessages: { type: Boolean, default: DEFAULT_NOTIFICATION_PREFS.emailMessages },
      emailProposals: { type: Boolean, default: DEFAULT_NOTIFICATION_PREFS.emailProposals },
      emailContracts: { type: Boolean, default: DEFAULT_NOTIFICATION_PREFS.emailContracts },
      emailMarketing: { type: Boolean, default: DEFAULT_NOTIFICATION_PREFS.emailMarketing },
    },
    isShowcase: { type: Boolean, default: false },
    ...demoFields,
    ...softDeleteFields,
  },
  { collection: "users", timestamps: true },
);

userSchema.index({ email: 1 }, { unique: true });
userSchema.index({ username: 1 }, { unique: true, partialFilterExpression: { username: { $type: "string" } } });
userSchema.index({ role: 1, status: 1 });
userSchema.index({ isDemo: 1, createdAt: -1 });

export const UserModel = registerModel<UserAttrs>("User", userSchema);
