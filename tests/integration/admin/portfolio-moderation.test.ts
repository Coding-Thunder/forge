import type { Types } from "mongoose";
import { describe, expect, it } from "vitest";
import { PORTFOLIO_MAX_PROJECTS } from "@/lib/validation/portfolio";
import { moderatePortfolioProjectAction } from "@/server/actions/admin/portfolio";
import { ConflictError, DemoRestrictedError, NotFoundError } from "@/server/errors";
import { AuditLogModel } from "@/server/models/audit-log";
import { NotificationModel } from "@/server/models/notification";
import { PortfolioProjectModel } from "@/server/models/portfolio-project";
import { UserModel } from "@/server/models/user";
import { listAdminPortfolioProjects, moderatePortfolioProject } from "@/server/services/admin/portfolio";
import { listOwnPortfolio } from "@/server/services/portfolio/service";
import { recomputeProfileCompletion } from "@/server/services/profile/completion";
import { getPublicFreelancerProfile } from "@/server/services/profile/public";
import { listPortfolioOptions } from "@/server/services/proposals/read";
import { actorFromUser, createAdminUser, createFreelancerProfile, createFreelancerUser, createPortfolioProject } from "../../factories";
import { setupTestDatabase } from "../../helpers/db";
import { catchError } from "../../helpers/errors";
import { getRevalidatePathCalls } from "../../helpers/next";
import { createPasswordUser, signIn } from "../auth/helpers";

/**
 * Portfolio moderation (F8, §17): staff remove a project with a reason
 * (soft delete plus a moderation record) and restore it; sample projects are
 * moderated in place without telling their sample freelancer.
 */

setupTestDatabase();

async function freelancerWithProject(isDemo = false) {
  const user = await createFreelancerUser({ isDemo });
  await createFreelancerProfile({ user: user._id, isDemo });
  const project = await createPortfolioProject({ freelancer: user._id, isDemo, title: "Spice exporter inventory dashboard" });
  await recomputeProfileCompletion(user._id.toHexString(), null);
  return { user, project, projectId: project._id.toHexString() };
}

async function profileProjectIds(username: string): Promise<string[]> {
  return ((await getPublicFreelancerProfile(username, null))?.portfolio ?? []).map((item) => item.id);
}

async function completionOf(userId: Types.ObjectId): Promise<number> {
  return (await UserModel.findById(userId).lean())?.profileCompletion ?? 0;
}

describe("portfolio moderation", () => {
  it("removes a project everywhere with a reason, tells the freelancer and restores it", async () => {
    const admin = actorFromUser(await createAdminUser());
    const { user, projectId } = await freelancerWithProject();
    const freelancer = actorFromUser(user);
    const username = user.username ?? "";
    const before = await completionOf(user._id);
    expect(await profileProjectIds(username)).toEqual([projectId]);

    const removed = await moderatePortfolioProject(admin, { projectId, action: "REMOVE", reason: "  Links to a phishing page  " });

    expect(removed).toEqual({ projectId, freelancerId: user._id.toHexString(), removed: true, isDemo: false });
    const stored = await PortfolioProjectModel.findById(projectId).lean();
    expect(stored?.deletedAt).toBeInstanceOf(Date);
    expect(stored?.moderation).toMatchObject({ reason: "Links to a phishing page" });
    expect(stored?.moderation?.by.toHexString()).toBe(admin.id);
    expect(await profileProjectIds(username)).toEqual([]);
    expect((await listOwnPortfolio(freelancer)).items).toEqual([]);
    expect(await listPortfolioOptions(freelancer)).toEqual([]);
    expect(await completionOf(user._id)).toBeLessThan(before);
    const notice = await NotificationModel.findOne({ user: user._id, title: "Your portfolio project was removed" }).lean();
    expect(notice?.body).toContain("Links to a phishing page");
    expect(await listAdminPortfolioProjects(admin, user._id.toHexString())).toEqual([
      expect.objectContaining({ id: projectId, removed: true, moderationReason: "Links to a phishing page", isDemo: false }),
    ]);

    expect(await catchError(moderatePortfolioProject(admin, { projectId, action: "REMOVE", reason: "Again please" }))).toBeInstanceOf(
      ConflictError,
    );

    await moderatePortfolioProject(admin, { projectId, action: "RESTORE", reason: "The link was fixed" });
    expect(await PortfolioProjectModel.findById(projectId).lean()).toMatchObject({ deletedAt: null, moderation: null });
    expect(await profileProjectIds(username)).toEqual([projectId]);
    expect(await completionOf(user._id)).toBe(before);
    expect(await NotificationModel.countDocuments({ user: user._id, title: "Your portfolio project is visible again" })).toBe(1);
    expect(await catchError(moderatePortfolioProject(admin, { projectId, action: "RESTORE", reason: "Again please" }))).toBeInstanceOf(
      ConflictError,
    );

    const audits = await AuditLogModel.find({ targetType: "portfolioProject", targetId: projectId }).sort({ createdAt: 1, _id: 1 }).lean();
    expect(audits.map((entry) => entry.action)).toEqual(["portfolio.removed", "portfolio.restored"]);
    expect(audits[0]?.metadata).toMatchObject({ reason: "Links to a phishing page", title: "Spice exporter inventory dashboard", targetIsDemo: false });
  });

  it("leaves projects the freelancer deleted alone", async () => {
    const admin = actorFromUser(await createAdminUser());
    const { user, projectId } = await freelancerWithProject();
    await PortfolioProjectModel.updateOne({ _id: projectId }, { $set: { deletedAt: new Date() } });

    expect(await listAdminPortfolioProjects(admin, user._id.toHexString())).toEqual([]);
    for (const action of ["REMOVE", "RESTORE"] as const) {
      expect(await catchError(moderatePortfolioProject(admin, { projectId, action, reason: "Testing access" }))).toBeInstanceOf(NotFoundError);
    }
  });

  it("restores a project only while the freelancer keeps fewer than the limit", async () => {
    const admin = actorFromUser(await createAdminUser());
    const { user, projectId } = await freelancerWithProject();
    await moderatePortfolioProject(admin, { projectId, action: "REMOVE", reason: "Links to a phishing page" });
    await PortfolioProjectModel.insertMany(
      Array.from({ length: PORTFOLIO_MAX_PROJECTS }, (_, index) => ({
        freelancer: user._id,
        title: `Another kept project ${index + 1}`,
        description: "A project the freelancer added after the removal.",
      })),
    );

    const refused = await catchError(moderatePortfolioProject(admin, { projectId, action: "RESTORE", reason: "The link was fixed" }));
    expect(refused).toBeInstanceOf(ConflictError);
    expect((refused as ConflictError).message).toContain(`${PORTFOLIO_MAX_PROJECTS} portfolio projects`);
    expect((await PortfolioProjectModel.findById(projectId).lean())?.deletedAt).toBeInstanceOf(Date);
  });

  it("lets staff remove a sample project in place, without telling its sample freelancer", async () => {
    const admin = actorFromUser(await createAdminUser());
    const { user, projectId } = await freelancerWithProject(true);

    const removed = await moderatePortfolioProject(admin, { projectId, action: "REMOVE", reason: "Sample image looks like a real brand" });

    expect(removed).toMatchObject({ removed: true, isDemo: true });
    // The seeded document is changed, never deleted, so a later seed run cannot bring it back.
    expect(await PortfolioProjectModel.findById(projectId).lean()).toMatchObject({ isDemo: true, moderation: { reason: "Sample image looks like a real brand" } });
    expect(await profileProjectIds(user.username ?? "")).toEqual([]);
    expect(await NotificationModel.countDocuments({ user: user._id })).toBe(0);
    const audit = await AuditLogModel.findOne({ action: "portfolio.removed", targetId: projectId }).lean();
    expect(audit?.metadata).toMatchObject({ targetIsDemo: true });
  });

  it("keeps sample staff accounts away from genuine projects", async () => {
    const sampleAdmin = actorFromUser(await createAdminUser({ isDemo: true }));
    const { projectId } = await freelancerWithProject();
    expect(await catchError(moderatePortfolioProject(sampleAdmin, { projectId, action: "REMOVE", reason: "Crossing data realms" }))).toBeInstanceOf(
      DemoRestrictedError,
    );
    expect((await PortfolioProjectModel.findById(projectId).lean())?.deletedAt).toBeNull();
  });

  it("works through the action and revalidates the profile, the portfolio and the admin user page", async () => {
    const admin = await createPasswordUser({ role: "ADMIN" });
    await signIn(admin.email);
    const { user, projectId } = await freelancerWithProject();
    const sample = await freelancerWithProject(true);

    const result = await moderatePortfolioProjectAction({ projectId, action: "REMOVE", reason: "Links to a phishing page" });
    expect(result).toMatchObject({
      ok: true,
      message: "Project removed. It no longer appears on the profile and the freelancer was told why.",
    });
    expect(getRevalidatePathCalls()).toEqual(
      expect.arrayContaining([
        { path: `/admin/users/${user._id.toHexString()}` },
        { path: "/freelancers", type: "layout" },
        { path: "/dashboard/portfolio" },
      ]),
    );
    expect(await moderatePortfolioProjectAction({ projectId: sample.projectId, action: "REMOVE", reason: "Hide this sample" })).toMatchObject({
      ok: true,
      message: "Sample project removed. It no longer appears on the profile.",
    });
    expect(await moderatePortfolioProjectAction({ projectId, action: "RESTORE", reason: "The link was fixed" })).toMatchObject({
      ok: true,
      message: "Project restored.",
    });
    expect(await PortfolioProjectModel.countDocuments({ freelancer: user._id, deletedAt: null })).toBe(1);
  });
});
