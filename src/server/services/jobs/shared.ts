import "server-only";
import type { Types } from "mongoose";
import type { JobStatus, ProposalStatus } from "@/lib/domain/enums";
import { can, type Permission } from "@/server/auth/rbac";
import type { Actor } from "@/server/auth/viewer";
import { toId, toObjectId } from "@/server/db/dto";
import { ForbiddenError } from "@/server/errors";
import { ClientProfileModel } from "@/server/models/client-profile";
import { FreelancerProfileModel } from "@/server/models/freelancer-profile";
import type { FileRefAttrs } from "@/server/models/_shared";
import { UserModel } from "@/server/models/user";
import type { FileRefDTO } from "@/server/storage";

/**
 * Helpers shared by the jobs, proposals and invitations services (F4): the
 * "changed underneath you" message, permission checks, excerpts and the
 * small person summaries the hiring screens show.
 */

/** Message for a conditional update that lost a race. */
export const CHANGED_UNDERNEATH = "This changed a moment ago. Refresh the page and try again.";

/** Proposals still in play: counted as applicants, notified of job changes, withdrawable. */
export const ACTIVE_PROPOSAL_STATUSES = ["SUBMITTED", "SHORTLISTED"] as const satisfies readonly ProposalStatus[];

/** Job statuses a client can still edit. */
export const EDITABLE_JOB_STATUSES = ["DRAFT", "OPEN", "PAUSED"] as const satisfies readonly JobStatus[];

/** MongoDB duplicate-key error (a unique index refused the write). */
export function isDuplicateKeyError(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === 11000;
}

/** Role check repeated in the service (the action wrapper checks it first; services never trust callers). */
export function assertPermission(actor: Actor, permission: Permission, message: string): void {
  if (!can(actor.role, permission)) throw new ForbiddenError(message);
}

/** First `max` characters of plain text on word boundaries, with an ellipsis when cut. */
export function excerpt(text: string, max = 220): string {
  const flat = text.replace(/\s+/g, " ").trim();
  if (flat.length <= max) return flat;
  const cut = flat.slice(0, max);
  const lastSpace = cut.lastIndexOf(" ");
  return `${(lastSpace > max * 0.6 ? cut.slice(0, lastSpace) : cut).replace(/[\s.,;:!?-]+$/, "")}…`;
}

export function toFileRefDTO(ref: FileRefAttrs): FileRefDTO {
  return { file: toId(ref.file), url: ref.url, name: ref.name, size: ref.size, mimeType: ref.mimeType };
}

export function toFileRefAttrs(ref: FileRefDTO): FileRefAttrs {
  return { file: toObjectId(ref.file), url: ref.url, name: ref.name, size: ref.size, mimeType: ref.mimeType };
}

export interface ClientSummary {
  id: string;
  /** Company name when the client set one, otherwise the person's name. */
  displayName: string;
  fullName: string;
  avatarUrl: string | null;
  logoUrl: string | null;
  country: string | null;
  city: string | null;
  ratingAvg: number;
  ratingCount: number;
  jobsPosted: number;
  hires: number;
  memberSince: string;
  isDemo: boolean;
}

export interface FreelancerSummary {
  id: string;
  fullName: string;
  username: string | null;
  avatarUrl: string | null;
  headline: string | null;
  country: string | null;
  hourlyRate: number;
  ratingAvg: number;
  ratingCount: number;
  jobsCompleted: number;
  skillIds: string[];
  visibility: "PUBLIC" | "PRIVATE";
  status: string;
  isDemo: boolean;
}

function uniqueIds(ids: readonly Types.ObjectId[]): Types.ObjectId[] {
  const seen = new Map<string, Types.ObjectId>();
  for (const id of ids) seen.set(id.toHexString(), id);
  return [...seen.values()];
}

/** Client summaries keyed by user id (users without a profile still get a name). */
export async function loadClientSummaries(ids: readonly Types.ObjectId[]): Promise<Map<string, ClientSummary>> {
  const unique = uniqueIds(ids);
  if (unique.length === 0) return new Map();
  const [users, profiles] = await Promise.all([
    UserModel.find({ _id: { $in: unique } }).select({ fullName: 1, avatar: 1, createdAt: 1, isDemo: 1 }).lean(),
    ClientProfileModel.find({ user: { $in: unique } })
      .select({ user: 1, companyName: 1, logo: 1, location: 1, ratingAvg: 1, ratingCount: 1, jobsPosted: 1, hires: 1 })
      .lean(),
  ]);
  const profileByUser = new Map(profiles.map((profile) => [profile.user.toHexString(), profile]));
  const result = new Map<string, ClientSummary>();
  for (const user of users) {
    const id = user._id.toHexString();
    const profile = profileByUser.get(id);
    const company = profile?.companyName?.trim();
    result.set(id, {
      id,
      displayName: company ? company : user.fullName,
      fullName: user.fullName,
      avatarUrl: user.avatar ?? null,
      logoUrl: profile?.logo ?? null,
      country: profile?.location?.country?.trim() || null,
      city: profile?.location?.city?.trim() || null,
      ratingAvg: profile?.ratingAvg ?? 0,
      ratingCount: profile?.ratingCount ?? 0,
      jobsPosted: profile?.jobsPosted ?? 0,
      hires: profile?.hires ?? 0,
      memberSince: user.createdAt.toISOString(),
      isDemo: Boolean(user.isDemo),
    });
  }
  return result;
}

/** Freelancer summaries keyed by user id (users without a profile get empty profile fields). */
export async function loadFreelancerSummaries(ids: readonly Types.ObjectId[]): Promise<Map<string, FreelancerSummary>> {
  const unique = uniqueIds(ids);
  if (unique.length === 0) return new Map();
  const [users, profiles] = await Promise.all([
    UserModel.find({ _id: { $in: unique } }).select({ fullName: 1, username: 1, avatar: 1, status: 1, isDemo: 1 }).lean(),
    FreelancerProfileModel.find({ user: { $in: unique } })
      .select({ user: 1, headline: 1, location: 1, hourlyRate: 1, ratingAvg: 1, ratingCount: 1, jobsCompleted: 1, skills: 1, visibility: 1 })
      .lean(),
  ]);
  const profileByUser = new Map(profiles.map((profile) => [profile.user.toHexString(), profile]));
  const result = new Map<string, FreelancerSummary>();
  for (const user of users) {
    const id = user._id.toHexString();
    const profile = profileByUser.get(id);
    result.set(id, {
      id,
      fullName: user.fullName,
      username: user.username ?? null,
      avatarUrl: user.avatar ?? null,
      headline: profile?.headline?.trim() || null,
      country: profile?.location?.country?.trim() || null,
      hourlyRate: profile?.hourlyRate ?? 0,
      ratingAvg: profile?.ratingAvg ?? 0,
      ratingCount: profile?.ratingCount ?? 0,
      jobsCompleted: profile?.jobsCompleted ?? 0,
      skillIds: (profile?.skills ?? []).map((skill) => skill.toHexString()),
      visibility: profile?.visibility ?? "PRIVATE",
      status: user.status,
      isDemo: Boolean(user.isDemo),
    });
  }
  return result;
}

/** Client display name for notification copy. */
export async function clientDisplayName(clientId: Types.ObjectId): Promise<string> {
  const summary = (await loadClientSummaries([clientId])).get(clientId.toHexString());
  return summary?.displayName ?? "The client";
}
