import "server-only";
import type { Types } from "mongoose";
import { PORTFOLIO_MAX_PROJECTS, type PortfolioProjectValues, type UpdatePortfolioProjectValues } from "@/lib/validation/portfolio";
import type { Actor, Viewer } from "@/server/auth/viewer";
import { connectDB } from "@/server/db/connect";
import { isObjectIdString, toIso, toIsoOrNull, toObjectId } from "@/server/db/dto";
import { withTransaction } from "@/server/db/transaction";
import { ConflictError, NotFoundError } from "@/server/errors";
import type { FileRefAttrs } from "@/server/models/_shared";
import { PortfolioProjectModel, type PortfolioProjectAttrs } from "@/server/models/portfolio-project";
import { UserModel } from "@/server/models/user";
import { assertSameDataRealm } from "@/server/security/demo-guard";
import { recomputeProfileCompletion } from "@/server/services/profile/completion";
import { assertCanEditOwnAccount, assertFreelancer, usableCategoryId, usableSkillIds } from "@/server/services/profile/shared";
import { getCategoryById, getSkillsByIds } from "@/server/services/taxonomy";
import { attachFileContext, getOwnedFileRefs, type FileRefDTO } from "@/server/storage";
import type { OwnPortfolioDTO, PortfolioProjectDTO } from "./types";

/**
 * Portfolio projects (F3): a freelancer's own work samples. Up to 30 kept
 * projects; deletion is soft (`deletedAt`), so proposals that referenced a
 * project simply stop showing it. Images are the freelancer's own
 * PORTFOLIO_IMAGE uploads.
 */

type LeanProject = PortfolioProjectAttrs & { _id: Types.ObjectId };

export const PORTFOLIO_LIMIT_MESSAGE = `You can keep up to ${PORTFOLIO_MAX_PROJECTS} portfolio projects. Delete one to add another.`;

function toFileRefDTO(ref: FileRefAttrs): FileRefDTO {
  return { file: ref.file.toHexString(), url: ref.url, name: ref.name, size: ref.size, mimeType: ref.mimeType };
}

async function toDTOs(projects: LeanProject[]): Promise<PortfolioProjectDTO[]> {
  const skillIds = [...new Set(projects.flatMap((project) => project.skills.map((id) => id.toHexString())))];
  const categoryIds = [...new Set(projects.flatMap((project) => (project.category ? [project.category.toHexString()] : [])))];
  const [skills, categories] = await Promise.all([getSkillsByIds(skillIds), Promise.all(categoryIds.map((id) => getCategoryById(id)))]);
  const skillNames = new Map(skills.map((skill) => [skill.id, skill.name]));
  const categoryNames = new Map(categories.flatMap((category) => (category ? [[category.id, category.name] as const] : [])));
  return projects.map((project) => {
    const categoryId = project.category?.toHexString() ?? null;
    const categoryName = categoryId ? categoryNames.get(categoryId) : undefined;
    return {
      id: project._id.toHexString(),
      title: project.title,
      description: project.description ?? "",
      category: categoryId && categoryName ? { id: categoryId, name: categoryName } : null,
      skills: project.skills.flatMap((id) => {
        const name = skillNames.get(id.toHexString());
        return name ? [{ id: id.toHexString(), name }] : [];
      }),
      images: (project.images ?? []).map(toFileRefDTO),
      link: project.link ?? null,
      completedAt: toIsoOrNull(project.completedAt ?? null),
      createdAt: toIso(project.createdAt),
      updatedAt: toIso(project.updatedAt),
    };
  });
}

/** The freelancer's kept projects, newest first. A read: works during a support view. */
export async function listOwnPortfolio(viewer: Pick<Viewer, "id">): Promise<OwnPortfolioDTO> {
  if (!isObjectIdString(viewer.id)) return { items: [], total: 0, limit: PORTFOLIO_MAX_PROJECTS };
  await connectDB();
  const projects = await PortfolioProjectModel.find({ freelancer: toObjectId(viewer.id), deletedAt: null })
    .sort({ createdAt: -1, _id: -1 })
    .limit(PORTFOLIO_MAX_PROJECTS * 2)
    .lean<LeanProject[]>();
  return { items: await toDTOs(projects), total: projects.length, limit: PORTFOLIO_MAX_PROJECTS };
}

interface CheckedProject {
  category: Types.ObjectId | null;
  skills: Types.ObjectId[];
  images: FileRefDTO[];
}

async function checkProjectInput(
  actor: Actor,
  input: PortfolioProjectValues,
  current?: Pick<LeanProject, "category" | "skills">,
): Promise<CheckedProject> {
  const [category, skills, images] = await Promise.all([
    input.categoryId ? usableCategoryId(input.categoryId, { field: "categoryId", current: current?.category ?? null }) : Promise.resolve(null),
    usableSkillIds(input.skillIds, { field: "skillIds", current: current?.skills }),
    getOwnedFileRefs(actor, input.imageFileIds, { purposes: ["PORTFOLIO_IMAGE"], field: "imageFileIds" }),
  ]);
  return { category, skills, images };
}

function projectFields(input: PortfolioProjectValues, checked: CheckedProject) {
  return {
    title: input.title,
    description: input.description,
    category: checked.category,
    skills: checked.skills,
    images: checked.images.map((ref) => ({ ...ref, file: toObjectId(ref.file) })),
    link: input.link,
    completedAt: input.completedAt,
  };
}

/** Adds a project to the actor's portfolio (at most 30 kept projects). */
export async function createPortfolioProject(actor: Actor, input: PortfolioProjectValues): Promise<{ projectId: string; total: number }> {
  assertCanEditOwnAccount(actor);
  assertFreelancer(actor);
  await connectDB();
  const checked = await checkProjectInput(actor, input);
  const freelancer = toObjectId(actor.id);
  return withTransaction(async (session) => {
    // Touching the user document makes concurrent creates by the same person
    // conflict, so the limit holds: the retried transaction counts again.
    await UserModel.updateOne({ _id: freelancer }, { $currentDate: { updatedAt: true } }, { session: session ?? undefined, timestamps: false });
    const kept = await PortfolioProjectModel.countDocuments({ freelancer, deletedAt: null }).session(session);
    if (kept >= PORTFOLIO_MAX_PROJECTS) throw new ConflictError(PORTFOLIO_LIMIT_MESSAGE);
    const [project] = await PortfolioProjectModel.create([{ freelancer, isDemo: actor.isDemo, ...projectFields(input, checked) }], { session });
    if (!project) throw new Error("portfolio.create: the project was not created");
    const projectId = project._id.toHexString();
    await attachFileContext(actor, checked.images.map((image) => image.file), { type: "PORTFOLIO", id: projectId }, session);
    await recomputeProfileCompletion(actor.id, session);
    return { projectId, total: kept + 1 };
  });
}

async function loadOwnProject(actor: Actor, projectId: string): Promise<LeanProject> {
  const project = await PortfolioProjectModel.findById(toObjectId(projectId)).lean<LeanProject>();
  // Missing, deleted and "not yours" look the same, so ids cannot be probed.
  if (!project || project.deletedAt || !project.freelancer.equals(toObjectId(actor.id))) {
    throw new NotFoundError("Portfolio project not found.");
  }
  assertSameDataRealm(actor, project);
  return project;
}

/** Edits one of the actor's own projects. */
export async function updatePortfolioProject(actor: Actor, input: UpdatePortfolioProjectValues): Promise<{ projectId: string }> {
  assertCanEditOwnAccount(actor);
  assertFreelancer(actor);
  await connectDB();
  const project = await loadOwnProject(actor, input.projectId);
  const checked = await checkProjectInput(actor, input, project);
  return withTransaction(async (session) => {
    const updated = await PortfolioProjectModel.findOneAndUpdate(
      { _id: project._id, freelancer: project.freelancer, deletedAt: null },
      { $set: projectFields(input, checked) },
      { runValidators: true, session },
    );
    if (!updated) throw new ConflictError("This project was deleted a moment ago. Refresh the page.");
    await attachFileContext(actor, checked.images.map((image) => image.file), { type: "PORTFOLIO", id: input.projectId }, session);
    await recomputeProfileCompletion(actor.id, session);
    return { projectId: input.projectId };
  });
}

/** Soft-deletes one of the actor's own projects. */
export async function deletePortfolioProject(actor: Actor, projectId: string): Promise<{ projectId: string; total: number }> {
  assertCanEditOwnAccount(actor);
  assertFreelancer(actor);
  await connectDB();
  const project = await loadOwnProject(actor, projectId);
  return withTransaction(async (session) => {
    const deleted = await PortfolioProjectModel.findOneAndUpdate(
      { _id: project._id, freelancer: project.freelancer, deletedAt: null },
      { $set: { deletedAt: new Date() } },
      { session },
    );
    if (!deleted) throw new ConflictError("This project was already deleted. Refresh the page.");
    const total = await PortfolioProjectModel.countDocuments({ freelancer: project.freelancer, deletedAt: null }).session(session);
    await recomputeProfileCompletion(actor.id, session);
    return { projectId, total };
  });
}
