import "server-only";
import type { ClientSession } from "mongoose";
import {
  isReservedUsername,
  isValidUsernameFormat,
  USERNAME_MAX_LENGTH,
  USERNAME_MIN_LENGTH,
} from "@/lib/domain/reserved-usernames";
import type { UsernameCheckResult } from "@/lib/validation/account";
import type { Actor } from "@/server/auth/viewer";
import { connectDB } from "@/server/db/connect";
import { toObjectId } from "@/server/db/dto";
import { ValidationError } from "@/server/errors";
import { UserModel } from "@/server/models/user";

/**
 * Usernames (F3): availability for the live check, and the uniqueness rule
 * enforced when a username is saved (the unique index is the final word).
 */

export const USERNAME_TAKEN_MESSAGE = "This username is taken. Choose another.";

function formatMessage(username: string): string | null {
  if (username.length < USERNAME_MIN_LENGTH) return `Use at least ${USERNAME_MIN_LENGTH} characters.`;
  if (username.length > USERNAME_MAX_LENGTH) return `Use at most ${USERNAME_MAX_LENGTH} characters.`;
  if (!isValidUsernameFormat(username)) return "Use letters, numbers, - or _, starting and ending with a letter or number.";
  return null;
}

/** Whether `username` (already lowercased) is free for the actor. Reads only. */
export async function checkUsernameAvailability(actor: Pick<Actor, "id" | "username">, rawUsername: string): Promise<UsernameCheckResult> {
  const username = rawUsername.trim().toLowerCase();
  const invalid = formatMessage(username);
  if (invalid) return { username, status: "invalid", message: invalid };
  if (isReservedUsername(username)) return { username, status: "reserved", message: "This username is reserved. Choose another." };
  if (actor.username === username) return { username, status: "current", message: "This is your current username." };
  await connectDB();
  const taken = await UserModel.exists({ username, _id: { $ne: toObjectId(actor.id) } });
  return taken ? { username, status: "taken", message: USERNAME_TAKEN_MESSAGE } : { username, status: "available", message: "This username is available." };
}

/** Throws a ValidationError on `username` when another account uses it. */
export async function assertUsernameFree(userId: string, username: string, session: ClientSession | null): Promise<void> {
  const taken = await UserModel.exists({ username, _id: { $ne: toObjectId(userId) } }).session(session);
  if (taken) throw new ValidationError(undefined, { username: [USERNAME_TAKEN_MESSAGE] });
}

/** MongoDB duplicate-key error on the username index (two people saving the same name at once). */
export function isUsernameConflict(error: unknown): boolean {
  if (typeof error !== "object" || error === null || !("code" in error) || error.code !== 11000) return false;
  const keyPattern = "keyPattern" in error ? error.keyPattern : null;
  return typeof keyPattern === "object" && keyPattern !== null && "username" in keyPattern;
}

/** Runs a write that sets a username, turning a duplicate-key race into the field error. */
export async function withUsernameConflictAsValidation<T>(write: () => Promise<T>): Promise<T> {
  try {
    return await write();
  } catch (error) {
    if (isUsernameConflict(error)) throw new ValidationError(undefined, { username: [USERNAME_TAKEN_MESSAGE] });
    throw error;
  }
}
