import "server-only";
import type { Role as DomainRole } from "@/lib/domain/enums";

/**
 * Roles and permissions (docs/ARCHITECTURE.md §11).
 *
 * Permissions say what a role may do in general. Services must additionally
 * check ownership (the actor is the job's client, a contract party, a
 * conversation participant, ...). Hiding buttons is only UX.
 */

export type Role = DomainRole;

export const PERMISSIONS = [
  "profile.manage_own", "jobs.browse",
  "job.create", "job.manage_own", "proposal.review", "invitation.send",
  "proposal.create", "proposal.manage_own", "invitation.respond", "saved_jobs.manage",
  "contract.participate", "message.use", "review.create", "dispute.create", "report.create",
  "subscription.manage_own", "withdrawal.request",
  "admin.access", "admin.users.read", "admin.users.manage", "admin.users.manage_admins",
  "admin.jobs.moderate", "admin.applications.read", "admin.contracts.read",
  "admin.disputes.manage", "admin.reports.manage", "admin.payments.read", "admin.payments.manage",
  "admin.subscriptions.manage", "admin.taxonomy.manage", "admin.announcements.manage",
  "admin.analytics.read", "admin.demo.manage", "admin.audit.read",
  "admin.settings.read", "admin.settings.manage",
  "support.view", "support.view_messages",
] as const;

export type Permission = (typeof PERMISSIONS)[number];

const FREELANCER_PERMISSIONS = [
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
] as const satisfies readonly Permission[];

const CLIENT_PERMISSIONS = [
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
] as const satisfies readonly Permission[];

const ADMIN_EXCLUDED: readonly Permission[] = ["admin.users.manage_admins", "admin.settings.manage"];

const ADMIN_PERMISSIONS: readonly Permission[] = [
  ...PERMISSIONS.filter((permission) => permission.startsWith("admin.") && !ADMIN_EXCLUDED.includes(permission)),
  "support.view",
];

export const ROLE_PERMISSIONS: Record<Role, readonly Permission[]> = {
  SUPER_ADMIN: PERMISSIONS,
  ADMIN: ADMIN_PERMISSIONS,
  CLIENT: CLIENT_PERMISSIONS,
  FREELANCER: FREELANCER_PERMISSIONS,
};

const PERMISSION_SETS: Record<Role, ReadonlySet<Permission>> = {
  SUPER_ADMIN: new Set(ROLE_PERMISSIONS.SUPER_ADMIN),
  ADMIN: new Set(ROLE_PERMISSIONS.ADMIN),
  CLIENT: new Set(ROLE_PERMISSIONS.CLIENT),
  FREELANCER: new Set(ROLE_PERMISSIONS.FREELANCER),
};

export function can(role: Role | null | undefined, permission: Permission): boolean {
  if (!role) return false;
  return PERMISSION_SETS[role]?.has(permission) ?? false;
}

export function isAdminRole(role: Role | null | undefined): boolean {
  return role === "ADMIN" || role === "SUPER_ADMIN";
}

export function isPermission(value: unknown): value is Permission {
  return typeof value === "string" && (PERMISSIONS as readonly string[]).includes(value);
}
