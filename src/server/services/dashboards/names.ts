import "server-only";
import type { Types } from "mongoose";
import { ClientProfileModel } from "@/server/models/client-profile";
import { UserModel } from "@/server/models/user";

/**
 * Display names of the other parties shown on a dashboard, in two queries
 * however many people are involved: clients by their company name when they
 * have one (as job cards show them), everyone else by their full name.
 */
export async function loadDisplayNames(ids: readonly Types.ObjectId[]): Promise<Map<string, string>> {
  const unique = [...new Map(ids.map((id) => [id.toHexString(), id])).values()];
  if (unique.length === 0) return new Map();
  const [users, profiles] = await Promise.all([
    UserModel.find({ _id: { $in: unique } }).select({ fullName: 1, role: 1 }).lean(),
    ClientProfileModel.find({ user: { $in: unique } }).select({ user: 1, companyName: 1 }).lean(),
  ]);
  const companyByUser = new Map(profiles.map((profile) => [profile.user.toHexString(), profile.companyName?.trim() ?? ""]));
  const names = new Map<string, string>();
  for (const user of users) {
    const id = user._id.toHexString();
    const company = user.role === "CLIENT" ? companyByUser.get(id) : undefined;
    names.set(id, company ? company : user.fullName);
  }
  return names;
}
