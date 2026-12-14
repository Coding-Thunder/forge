import "server-only";
import mongoose, { type ClientSession } from "mongoose";
import { connectDB } from "@/server/db/connect";
import { UserModel } from "@/server/models/user";

/**
 * Signs the showcase accounts out everywhere (docs/ARCHITECTURE.md §17):
 * deletes every Better Auth session of every `isShowcase` user and returns
 * how many were deleted. Runs when a super admin turns
 * `features.showcaseLogins` off (inside the settings transaction) and for
 * "Sign out all sample accounts" on /admin/demo-data. It uses the raw
 * collection so it can join a transaction and does not import Better Auth
 * (which reads the platform settings). `userId` is stored as an ObjectId;
 * the hex string form is matched too.
 */
export async function deleteShowcaseSessions(session: ClientSession | null = null): Promise<number> {
  await connectDB();
  const users = await UserModel.find({ isShowcase: true }).select({ _id: 1 }).session(session).lean();
  if (users.length === 0) return 0;
  const db = mongoose.connection.db;
  if (!db) throw new Error("MongoDB is not connected.");
  const ids = users.map((user) => user._id);
  const result = await db
    .collection("sessions")
    .deleteMany({ userId: { $in: [...ids, ...ids.map((id) => id.toHexString())] } }, session ? { session } : {});
  return result.deletedCount;
}
