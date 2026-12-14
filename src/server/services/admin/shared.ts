import "server-only";
import type { Types } from "mongoose";
import type { Role } from "@/lib/domain/enums";
import { DATA_REALM_FILTERS, type DataRealmFilter } from "@/lib/validation/admin";
import { searchParamEnum, type SearchParamValue } from "@/lib/validation/common";
import { can, type Permission } from "@/server/auth/rbac";
import type { Viewer } from "@/server/auth/viewer";
import { connectDB } from "@/server/db/connect";
import { ForbiddenError } from "@/server/errors";
import { UserModel } from "@/server/models/user";

/**
 * Helpers shared by the admin console services (F8): permission checks, the
 * real/demo list filter and compact user references for list rows.
 */

/** What read services need from the signed-in staff member. */
export type AdminViewer = Pick<Viewer, "id" | "role">;

export function assertAdminPermission(viewer: AdminViewer, permission: Permission, message?: string): void {
  if (!can(viewer.role, permission)) throw new ForbiddenError(message);
}

/** `?data=` → which records a list shows (real by default, §17). */
export function parseDataRealm(value: SearchParamValue): DataRealmFilter {
  return searchParamEnum(value, DATA_REALM_FILTERS) ?? "real";
}

export function realmFilter(realm: DataRealmFilter): { isDemo?: boolean } {
  if (realm === "real") return { isDemo: false };
  if (realm === "demo") return { isDemo: true };
  return {};
}

/** Text for a case-insensitive "contains" match, with regex characters escaped. */
export function containsPattern(text: string): RegExp {
  return new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
}

export interface AdminUserRefDTO {
  id: string;
  fullName: string;
  email: string;
  username: string | null;
  role: Role | null;
  isDemo: boolean;
  deleted: boolean;
}

/** Names and emails of the given users, for list rows. Unknown ids are simply absent. */
export async function loadUserRefs(ids: Iterable<Types.ObjectId | null | undefined>): Promise<Map<string, AdminUserRefDTO>> {
  const unique = new Map<string, Types.ObjectId>();
  for (const id of ids) if (id) unique.set(id.toHexString(), id);
  if (unique.size === 0) return new Map();
  await connectDB();
  const users = await UserModel.find({ _id: { $in: [...unique.values()] } })
    .select({ fullName: 1, email: 1, username: 1, role: 1, isDemo: 1, deletedAt: 1 })
    .lean();
  return new Map(
    users.map((user) => [
      user._id.toHexString(),
      {
        id: user._id.toHexString(),
        fullName: user.fullName,
        email: user.email,
        username: user.username ?? null,
        role: user.role ?? null,
        isDemo: Boolean(user.isDemo),
        deleted: Boolean(user.deletedAt),
      },
    ]),
  );
}

/** A user reference for a row, with a stable placeholder when the account no longer exists. */
export function userRefOrMissing(refs: Map<string, AdminUserRefDTO>, id: Types.ObjectId | null | undefined): AdminUserRefDTO | null {
  if (!id) return null;
  return (
    refs.get(id.toHexString()) ?? {
      id: id.toHexString(),
      fullName: "Deleted account",
      email: "",
      username: null,
      role: null,
      isDemo: false,
      deleted: true,
    }
  );
}
