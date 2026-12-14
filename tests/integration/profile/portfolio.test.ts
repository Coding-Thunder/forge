import { Types } from "mongoose";
import { describe, expect, it } from "vitest";
import { PORTFOLIO_MAX_PROJECTS } from "@/lib/validation/portfolio";
import { createPortfolioProjectAction, deletePortfolioProjectAction, updatePortfolioProjectAction } from "@/server/actions/portfolio";
import { toObjectId } from "@/server/db/dto";
import { DemoRestrictedError } from "@/server/errors";
import { FileModel } from "@/server/models/file";
import { PortfolioProjectModel } from "@/server/models/portfolio-project";
import { UserModel } from "@/server/models/user";
import { createPortfolioProject, listOwnPortfolio, PORTFOLIO_LIMIT_MESSAGE } from "@/server/services/portfolio/service";
import { setupTestDatabase } from "../../helpers/db";
import { catchError } from "../../helpers/errors";
import { createActor } from "../../factories";
import { signedIn, taxonomy, uploadPicture } from "./helpers";

setupTestDatabase();

function project(overrides: Partial<Parameters<typeof createPortfolioProjectAction>[0]> = {}) {
  return {
    title: "Clinic booking app",
    description: "Appointments, reminders and payments for a chain of dental clinics.",
    categoryId: "",
    skillIds: [],
    imageFileIds: [],
    link: "",
    completedAt: "",
    ...overrides,
  };
}

async function keptProjects(userId: string): Promise<number> {
  return PortfolioProjectModel.countDocuments({ freelancer: toObjectId(userId), deletedAt: null });
}

describe("portfolio projects", () => {
  it("creates, edits and soft-deletes projects without a membership", async () => {
    const user = await signedIn({ role: "FREELANCER", membership: "none" });
    const { categoryId, skillIds } = await taxonomy(3);
    const first = await uploadPicture("PORTFOLIO_IMAGE", "home.png");
    const second = await uploadPicture("PORTFOLIO_IMAGE", "detail.png");

    const created = await createPortfolioProjectAction(
      project({ categoryId, skillIds: skillIds.slice(0, 2), imageFileIds: [first.file], link: "https://clinic.example.com", completedAt: "2026-02-15" }),
    );
    expect(created).toMatchObject({ ok: true, data: { total: 1 } });
    const projectId = created.ok ? created.data.projectId : "";
    expect((await UserModel.findById(user.userId).orFail().lean()).profileCompletion).toBeGreaterThanOrEqual(15);

    const listed = await listOwnPortfolio({ id: user.userId });
    expect(listed).toMatchObject({ total: 1, limit: PORTFOLIO_MAX_PROJECTS });
    expect(listed.items[0]).toMatchObject({
      id: projectId,
      title: "Clinic booking app",
      category: { id: categoryId },
      images: [{ file: first.file, url: first.url }],
      link: "https://clinic.example.com",
    });
    expect(listed.items[0]?.skills.map((skill) => skill.id)).toEqual(skillIds.slice(0, 2));
    expect(listed.items[0]?.completedAt?.startsWith("2026-02-1")).toBe(true);

    expect(
      await updatePortfolioProjectAction({ projectId, ...project({ title: "Clinic booking platform", imageFileIds: [second.file, first.file] }) }),
    ).toMatchObject({ ok: true, data: { projectId } });
    const updated = await PortfolioProjectModel.findById(projectId).orFail().lean();
    expect(updated).toMatchObject({ title: "Clinic booking platform", category: null, link: null, completedAt: null });
    expect(updated.images.map((image) => image.file.toHexString())).toEqual([second.file, first.file]);
    for (const file of [first, second]) {
      const stored = await FileModel.findById(file.file).orFail().lean();
      expect(stored.contexts).toEqual([expect.objectContaining({ type: "PORTFOLIO", id: toObjectId(projectId) })]);
    }

    expect(await deletePortfolioProjectAction({ projectId })).toEqual({ ok: true, data: { projectId, total: 0 }, message: "Project deleted" });
    expect((await PortfolioProjectModel.findById(projectId).orFail().lean()).deletedAt).toBeInstanceOf(Date);
    expect(await listOwnPortfolio({ id: user.userId })).toMatchObject({ items: [], total: 0 });
    expect((await UserModel.findById(user.userId).orFail().lean()).profileCompletion).toBe(10);
    // A deleted project cannot be edited or deleted again.
    expect(await updatePortfolioProjectAction({ projectId, ...project() })).toMatchObject({ ok: false, error: { code: "NOT_FOUND" } });
    expect(await deletePortfolioProjectAction({ projectId })).toMatchObject({ ok: false, error: { code: "NOT_FOUND" } });
  });

  it("keeps at most 30 projects", async () => {
    const user = await signedIn({ role: "FREELANCER" });
    const freelancer = toObjectId(user.userId);
    await PortfolioProjectModel.insertMany(
      Array.from({ length: PORTFOLIO_MAX_PROJECTS - 1 }, (_, index) => ({ freelancer, title: `Earlier project ${index + 1}` })),
    );

    expect(await createPortfolioProjectAction(project())).toMatchObject({ ok: true, data: { total: PORTFOLIO_MAX_PROJECTS } });
    const refused = await createPortfolioProjectAction(project({ title: "One too many" }));
    expect(refused).toMatchObject({ ok: false, error: { code: "CONFLICT", message: PORTFOLIO_LIMIT_MESSAGE } });
    expect(await keptProjects(user.userId)).toBe(PORTFOLIO_MAX_PROJECTS);

    // Deleted projects do not count.
    const oldest = await PortfolioProjectModel.findOne({ freelancer }).sort({ createdAt: 1 }).orFail();
    expect(await deletePortfolioProjectAction({ projectId: oldest._id.toHexString() })).toMatchObject({ ok: true });
    expect(await createPortfolioProjectAction(project({ title: "Room again" }))).toMatchObject({ ok: true });
  });

  it("validates the fields", async () => {
    await signedIn({ role: "FREELANCER" });
    const tooManyImages = Array.from({ length: 7 }, () => new Types.ObjectId().toHexString());
    expect(await createPortfolioProjectAction(project({ title: "ab" }))).toMatchObject({
      ok: false,
      error: { code: "VALIDATION", fieldErrors: { title: expect.any(Array) } },
    });
    expect(await createPortfolioProjectAction(project({ imageFileIds: tooManyImages }))).toMatchObject({
      ok: false,
      error: { fieldErrors: { imageFileIds: expect.any(Array) } },
    });
    expect(await createPortfolioProjectAction(project({ completedAt: "2999-01-01" }))).toMatchObject({
      ok: false,
      error: { fieldErrors: { completedAt: expect.any(Array) } },
    });
    expect(await createPortfolioProjectAction(project({ link: "ftp://files.example.com" }))).toMatchObject({
      ok: false,
      error: { fieldErrors: { link: expect.any(Array) } },
    });
    expect(await createPortfolioProjectAction(project({ categoryId: new Types.ObjectId().toHexString() }))).toMatchObject({
      ok: false,
      error: { fieldErrors: { categoryId: ["Choose a category from the list."] } },
    });
  });
});

describe("ownership", () => {
  it("hides other freelancers' projects and refuses their images", async () => {
    await signedIn({ role: "FREELANCER" });
    const othersImage = await uploadPicture("PORTFOLIO_IMAGE");
    const othersProject = await createPortfolioProjectAction(project({ imageFileIds: [othersImage.file] }));
    const othersProjectId = othersProject.ok ? othersProject.data.projectId : "";

    const user = await signedIn({ role: "FREELANCER" });
    expect(await updatePortfolioProjectAction({ projectId: othersProjectId, ...project({ title: "Taken over" }) })).toMatchObject({
      ok: false,
      error: { code: "NOT_FOUND" },
    });
    expect(await deletePortfolioProjectAction({ projectId: othersProjectId })).toMatchObject({ ok: false, error: { code: "NOT_FOUND" } });
    expect((await PortfolioProjectModel.findById(othersProjectId).orFail().lean()).title).toBe("Clinic booking app");

    expect(await createPortfolioProjectAction(project({ imageFileIds: [othersImage.file] }))).toMatchObject({
      ok: false,
      error: { code: "VALIDATION", fieldErrors: { imageFileIds: ["One of the files could not be found. Upload it again."] } },
    });
    const avatar = await uploadPicture("AVATAR");
    expect(await createPortfolioProjectAction(project({ imageFileIds: [avatar.file] }))).toMatchObject({
      ok: false,
      error: { code: "VALIDATION", fieldErrors: { imageFileIds: expect.any(Array) } },
    });
    expect(await keptProjects(user.userId)).toBe(0);
  });

  it("is only for freelancers and real accounts", async () => {
    await signedIn({ role: "CLIENT" });
    expect(await createPortfolioProjectAction(project())).toMatchObject({ ok: false, error: { code: "FORBIDDEN" } });

    const { actor } = await createActor({ role: "FREELANCER", isDemo: true });
    const error = await catchError(
      createPortfolioProject(actor, {
        title: "Sample",
        description: "",
        categoryId: null,
        skillIds: [],
        imageFileIds: [],
        link: null,
        completedAt: null,
      }),
    );
    expect(error).toBeInstanceOf(DemoRestrictedError);
  });
});
