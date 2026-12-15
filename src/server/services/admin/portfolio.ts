import "server-only";
import { PORTFOLIO_MAX_PROJECTS } from "@/lib/validation/portfolio";
import type { PortfolioModerationAction } from "@/lib/validation/portfolio-moderation";
import { recordAudit } from "@/server/audit";
import { can } from "@/server/auth/rbac";
import type { Actor } from "@/server/auth/viewer";
import { connectDB } from "@/server/db/connect";
import { isObjectIdString, toIso, toIsoOrNull, toObjectId } from "@/server/db/dto";
import type { LeanDocument } from "@/server/db/pagination";
import { withTransaction } from "@/server/db/transaction";
import { ConflictError, ForbiddenError, NotFoundError } from "@/server/errors";
import { PortfolioProjectModel, type PortfolioProjectAttrs } from "@/server/models/portfolio-project";
import { UserModel } from "@/server/models/user";
import { notify } from "@/server/notifications";
import { assertCanModerate } from "@/server/security/demo-guard";
import { recomputeProfileCompletion } from "@/server/services/profile/completion";
import { assertAdminPermission, excerpt, type AdminViewer } from "./shared";

/**
 * Portfolio moderation (F8, admin.reports.manage): an admin removes a
 * freelancer's portfolio project with a reason, or restores one the FORGE
 * team removed, from the member's admin page.
 *
 * Removal is a soft delete (`deletedAt`) plus a `moderation` record, so every
 * read that skips deleted projects (the public profile, the proposal form,
 * the owner's portfolio and its 30-project limit) stops showing it, and
 * proposals that included it leave it out entirely; restoring clears both.
 * Profile completion is recomputed, both moves are audited and a real
 * freelancer is told.
 *
 * Real staff moderate sample projects too (§17, `assertCanModerate`): the
 * seeded document is changed in place, never deleted, so an insert-only seed
 * run never brings a removed sample back, and sample freelancers are never
 * notified.
 */

type LeanProject = LeanDocument<PortfolioProjectAttrs>;

export interface AdminPortfolioProjectDTO {
  id: string;
  title: string;
  excerpt: string | null;
  /** The project's external link (http and https only), shown as text. */
  link: string | null;
  imageCount: number;
  createdAt: string;
  /** Removed by the FORGE team (hidden everywhere; can be restored). */
  removed: boolean;
  moderationReason: string | null;
  moderatedAt: string | null;
  isDemo: boolean;
}

/**
 * A freelancer's portfolio as staff see it, newest first: the projects they
 * keep and the ones the FORGE team removed. Projects the freelancer deleted
 * themselves are not listed.
 */
export async function listAdminPortfolioProjects(viewer: AdminViewer, userId: string): Promise<AdminPortfolioProjectDTO[]> {
  assertAdminPermission(viewer, "admin.reports.manage");
  if (!isObjectIdString(userId)) throw new NotFoundError("User not found.");
  await connectDB();
  const projects = await PortfolioProjectModel.find({
    freelancer: toObjectId(userId),
    $or: [{ deletedAt: null }, { moderation: { $ne: null } }],
  })
    .sort({ createdAt: -1, _id: -1 })
    .limit(PORTFOLIO_MAX_PROJECTS * 2)
    .lean<LeanProject[]>();
  return projects.map((project) => ({
    id: project._id.toHexString(),
    title: project.title,
    excerpt: excerpt(project.description),
    link: project.link && /^https?:\/\//i.test(project.link) ? project.link : null,
    imageCount: project.images?.length ?? 0,
    createdAt: toIso(project.createdAt),
    removed: Boolean(project.deletedAt),
    moderationReason: project.moderation?.reason ?? null,
    moderatedAt: toIsoOrNull(project.moderation?.at ?? null),
    isDemo: Boolean(project.isDemo),
  }));
}

export interface ModeratePortfolioProjectResult {
  projectId: string;
  freelancerId: string;
  removed: boolean;
  /** A seeded sample project: its freelancer was not notified. */
  isDemo: boolean;
}

const NOT_FOUND = "Portfolio project not found.";
const ALREADY_REMOVED = "This project was already removed.";
const NOT_REMOVED = "This project is not removed.";
const LIMIT_REACHED = `This freelancer already keeps ${PORTFOLIO_MAX_PROJECTS} portfolio projects, so this one can't be restored until they delete one.`;

export async function moderatePortfolioProject(
  actor: Actor,
  input: { projectId: string; action: PortfolioModerationAction; reason: string },
): Promise<ModeratePortfolioProjectResult> {
  if (!can(actor.role, "admin.reports.manage")) throw new ForbiddenError();
  if (!isObjectIdString(input.projectId)) throw new NotFoundError(NOT_FOUND);
  await connectDB();
  const project = await PortfolioProjectModel.findById(toObjectId(input.projectId)).lean<LeanProject>();
  // A project its owner deleted is gone from every page: there is nothing to moderate.
  if (!project || (project.deletedAt && !project.moderation)) throw new NotFoundError(NOT_FOUND);
  const isDemo = Boolean(project.isDemo);
  assertCanModerate(actor, { isDemo });
  const removing = input.action === "REMOVE";
  if (removing && project.deletedAt) throw new ConflictError(ALREADY_REMOVED);
  if (!removing && !project.deletedAt) throw new ConflictError(NOT_REMOVED);
  const reason = input.reason.trim();
  const projectId = project._id.toHexString();
  const freelancerId = project.freelancer.toHexString();

  await withTransaction(async (session) => {
    if (!removing) {
      // Like adding a project: touching the user document makes a concurrent add conflict, so the limit holds.
      await UserModel.updateOne({ _id: project.freelancer }, { $currentDate: { updatedAt: true } }, { session: session ?? undefined, timestamps: false });
      const kept = await PortfolioProjectModel.countDocuments({ freelancer: project.freelancer, deletedAt: null }).session(session);
      if (kept >= PORTFOLIO_MAX_PROJECTS) throw new ConflictError(LIMIT_REACHED);
    }
    const now = new Date();
    const updated = await PortfolioProjectModel.findOneAndUpdate(
      removing ? { _id: project._id, deletedAt: null } : { _id: project._id, deletedAt: { $ne: null }, moderation: { $ne: null } },
      {
        $set: removing
          ? { deletedAt: now, moderation: { reason, by: toObjectId(actor.id), at: now } }
          : { deletedAt: null, moderation: null },
      },
      { returnDocument: "after", session },
    ).lean();
    if (!updated) throw new ConflictError(removing ? ALREADY_REMOVED : NOT_REMOVED);
    await recomputeProfileCompletion(freelancerId, session);
    await recordAudit({
      actor,
      action: removing ? "portfolio.removed" : "portfolio.restored",
      targetType: "portfolioProject",
      targetId: projectId,
      targetUserId: freelancerId,
      metadata: { reason, title: project.title, targetIsDemo: isDemo },
      session,
    });
    // Sample freelancers are not notified (§17): the notice would be a sample record outside any seeded batch.
    if (isDemo) return;
    await notify({
      userId: freelancerId,
      type: "SYSTEM",
      title: removing ? "Your portfolio project was removed" : "Your portfolio project is visible again",
      body: removing
        ? `The FORGE team removed "${project.title}" from your portfolio. It no longer appears on your profile or in proposals that included it. Reason: ${reason}`
        : `The FORGE team restored "${project.title}". It appears on your profile again.`,
      link: "/dashboard/portfolio",
      email: {
        subject: removing ? `Your portfolio project was removed: ${project.title}` : `Your portfolio project is visible again: ${project.title}`,
        category: "ACCOUNT",
      },
      session,
    });
  });

  return { projectId, freelancerId, removed: removing, isDemo };
}
