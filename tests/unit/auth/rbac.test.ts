import { describe, expect, it } from "vitest";
import { PERMISSIONS, ROLE_PERMISSIONS, can, isAdminRole, isPermission, type Permission, type Role } from "@/server/auth/rbac";

/** The role table from docs/ARCHITECTURE.md §11, written out independently of the implementation. */
const FREELANCER: readonly Permission[] = [
  "profile.manage_own",
  "jobs.browse",
  "proposal.create",
  "proposal.manage_own",
  "invitation.respond",
  "saved_jobs.manage",
  "contract.participate",
  "message.use",
  "review.create",
  "dispute.create",
  "report.create",
  "subscription.manage_own",
  "withdrawal.request",
];

const CLIENT: readonly Permission[] = [
  "profile.manage_own",
  "jobs.browse",
  "job.create",
  "job.manage_own",
  "proposal.review",
  "invitation.send",
  "contract.participate",
  "message.use",
  "review.create",
  "dispute.create",
  "report.create",
  "subscription.manage_own",
];

const ADMIN: readonly Permission[] = [
  "admin.access",
  "admin.users.read",
  "admin.users.manage",
  "admin.jobs.moderate",
  "admin.applications.read",
  "admin.contracts.read",
  "admin.disputes.manage",
  "admin.reports.manage",
  "admin.payments.read",
  "admin.payments.manage",
  "admin.subscriptions.manage",
  "admin.taxonomy.manage",
  "admin.announcements.manage",
  "admin.analytics.read",
  "admin.demo.manage",
  "admin.audit.read",
  "admin.settings.read",
  "support.view",
];

const EXPECTED: Record<Role, readonly Permission[]> = {
  SUPER_ADMIN: PERMISSIONS,
  ADMIN,
  CLIENT,
  FREELANCER,
};

const ROLES = Object.keys(EXPECTED) as Role[];

describe("role permissions", () => {
  it.each(ROLES)("%s has exactly the permissions in the contract", (role) => {
    expect([...ROLE_PERMISSIONS[role]].sort()).toEqual([...EXPECTED[role]].sort());
  });

  it("answers every role and permission pair from the table", () => {
    for (const role of ROLES) {
      for (const permission of PERMISSIONS) {
        expect(can(role, permission), `${role} ${permission}`).toBe(EXPECTED[role].includes(permission));
      }
    }
  });

  it("keeps the sensitive permissions for super admins", () => {
    for (const permission of ["admin.users.manage_admins", "admin.settings.manage", "support.view_messages"] as const) {
      expect(can("SUPER_ADMIN", permission)).toBe(true);
      expect(can("ADMIN", permission)).toBe(false);
    }
  });

  it("gives accounts without a role nothing", () => {
    for (const permission of PERMISSIONS) {
      expect(can(null, permission)).toBe(false);
      expect(can(undefined, permission)).toBe(false);
    }
  });
});

describe("helpers", () => {
  it("recognises admin roles", () => {
    expect(ROLES.filter((role) => isAdminRole(role)).sort()).toEqual(["ADMIN", "SUPER_ADMIN"]);
    expect(isAdminRole(null)).toBe(false);
  });

  it("recognises permission names", () => {
    expect(isPermission("admin.audit.read")).toBe(true);
    expect(isPermission("admin.*")).toBe(false);
    expect(isPermission(42)).toBe(false);
  });
});
