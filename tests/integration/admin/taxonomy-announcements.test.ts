import { beforeEach, describe, expect, it } from "vitest";
import {
  announcementFormSchema,
  categoryFormSchema,
  skillFormSchema,
  toIstDateTimeInputValue,
  type AnnouncementFormInput,
} from "@/lib/validation/admin";
import { createCategoryAction } from "@/server/actions/admin/taxonomy";
import { clearCache } from "@/server/cache";
import { ConflictError, ValidationError } from "@/server/errors";
import { AnnouncementModel } from "@/server/models/announcement";
import { AuditLogModel } from "@/server/models/audit-log";
import * as announcementsAdmin from "@/server/services/announcements/admin";
import { getActiveAnnouncements } from "@/server/services/announcements/read";
import { listCategories, listSkills } from "@/server/services/taxonomy";
import * as taxonomyAdmin from "@/server/services/taxonomy/admin";
import { actorFromUser, createAdminUser, createCategory, createJob, createSkill } from "../../factories";
import { setupTestDatabase } from "../../helpers/db";
import { catchError } from "../../helpers/errors";
import { getRevalidatePathCalls } from "../../helpers/next";
import { createPasswordUser, signIn } from "../auth/helpers";

setupTestDatabase();

beforeEach(() => {
  clearCache();
});

const PAGE = { page: 1, pageSize: 20 };

function category(name: string, slug = "") {
  return categoryFormSchema.parse({ name, slug, description: `Work in ${name.toLowerCase()}.`, icon: "code-xml", isActive: true });
}

describe("categories", () => {
  it("creates categories with unique slugs and refreshes the cached taxonomy", async () => {
    const admin = actorFromUser(await createAdminUser());
    expect(await listCategories()).toEqual([]);

    const web = await taxonomyAdmin.createCategory(admin, category("Web development"));
    expect(web.slug).toBe("web-development");
    expect((await listCategories()).map((item) => item.slug)).toEqual(["web-development"]);

    const duplicate = await catchError(taxonomyAdmin.createCategory(admin, category("Web Development!")));
    expect(duplicate).toBeInstanceOf(ValidationError);
    expect((duplicate as ValidationError).fieldErrors).toEqual({ slug: ["Another category already uses this slug."] });

    const design = await taxonomyAdmin.createCategory(admin, category("Design", "design-and-creative"));
    expect(design.slug).toBe("design-and-creative");
    expect((await listCategories()).map((item) => item.order)).toEqual([1, 2]);
    expect(await AuditLogModel.countDocuments({ action: "category.created" })).toBe(2);
  });

  it("renames, reorders and deactivates categories", async () => {
    const admin = actorFromUser(await createAdminUser());
    const web = await taxonomyAdmin.createCategory(admin, category("Web development"));
    const design = await taxonomyAdmin.createCategory(admin, category("Design"));

    await taxonomyAdmin.moveCategory(admin, { categoryId: design.id, direction: "UP" });
    expect((await listCategories()).map((item) => item.slug)).toEqual(["design", "web-development"]);
    expect(await catchError(taxonomyAdmin.moveCategory(admin, { categoryId: design.id, direction: "UP" }))).toBeInstanceOf(ConflictError);

    const renamed = await taxonomyAdmin.updateCategory(admin, { ...category("Web and mobile", "web-mobile"), categoryId: web.id });
    expect(renamed.slug).toBe("web-mobile");
    expect((await listCategories()).find((item) => item.id === web.id)?.name).toBe("Web and mobile");

    await taxonomyAdmin.setCategoryActive(admin, { categoryId: web.id, isActive: false });
    expect((await listCategories()).map((item) => item.slug)).toEqual(["design"]);
    expect((await listCategories({ includeInactive: true })).map((item) => item.slug)).toEqual(["design", "web-mobile"]);
    expect(await catchError(taxonomyAdmin.setCategoryActive(admin, { categoryId: web.id, isActive: false }))).toBeInstanceOf(ConflictError);

    const audit = (await AuditLogModel.find({ targetType: "category" }).sort({ createdAt: 1, _id: 1 }).lean()).map((entry) => entry.action);
    expect(audit).toEqual(["category.created", "category.created", "category.reordered", "category.updated", "category.deactivated"]);

    const overview = await taxonomyAdmin.getAdminTaxonomy(admin);
    expect(overview.categories.map((item) => [item.slug, item.isActive])).toEqual([
      ["design", true],
      ["web-mobile", false],
    ]);
  });

  it("counts each category's jobs by realm, never summed, leaving out deleted jobs", async () => {
    const admin = actorFromUser(await createAdminUser());
    const web = await createCategory({ name: "Web development", slug: "web-development", order: 1 });
    await createCategory({ name: "Design", slug: "design", order: 2 });
    const inWeb = { category: web._id, skills: [(await createSkill({ category: web._id }))._id] };
    await createJob(inWeb);
    await createJob({ ...inWeb, status: "CLOSED" });
    await createJob({ ...inWeb, deletedAt: new Date() });
    await createJob({ ...inWeb, isDemo: true });
    await createJob({ ...inWeb, isDemo: true, deletedAt: new Date() });

    const overview = await taxonomyAdmin.getAdminTaxonomy(admin);
    expect(overview.categories.map((item) => [item.slug, item.jobCount])).toEqual([
      ["web-development", { genuine: 2, sample: 1 }],
      ["design", { genuine: 0, sample: 0 }],
    ]);
  });

  it("revalidates the public category pages from the action", async () => {
    const admin = await createPasswordUser({ role: "ADMIN" });
    await signIn(admin.email);
    const result = await createCategoryAction({ name: "Data science", slug: "", description: "", icon: "database", isActive: true });
    expect(result.ok).toBe(true);
    const paths = getRevalidatePathCalls().map((call) => call.path);
    expect(paths).toEqual(expect.arrayContaining(["/admin/categories", "/categories"]));
  });
});

describe("skills", () => {
  it("creates, renames and deactivates skills with unique slugs", async () => {
    const admin = actorFromUser(await createAdminUser());
    const web = await taxonomyAdmin.createCategory(admin, category("Web development"));
    expect(await listSkills()).toEqual([]);

    const react = await taxonomyAdmin.createSkill(admin, skillFormSchema.parse({ name: "React", slug: "", categoryId: web.id, isActive: true }));
    expect(react.slug).toBe("react");
    expect((await listSkills({ categoryId: web.id })).map((skill) => skill.name)).toEqual(["React"]);
    expect(
      await catchError(taxonomyAdmin.createSkill(admin, skillFormSchema.parse({ name: "React", slug: "", categoryId: web.id, isActive: true }))),
    ).toBeInstanceOf(ValidationError);

    const renamed = await taxonomyAdmin.updateSkill(admin, {
      ...skillFormSchema.parse({ name: "React.js", slug: "", categoryId: web.id, isActive: true }),
      skillId: react.id,
    });
    expect(renamed.slug).toBe("react-js");
    await taxonomyAdmin.setSkillActive(admin, { skillId: react.id, isActive: false });
    expect(await listSkills()).toEqual([]);
    expect((await listSkills({ includeInactive: true })).map((skill) => skill.slug)).toEqual(["react-js"]);
    expect((await taxonomyAdmin.getAdminTaxonomy(admin)).categories[0]).toMatchObject({ skillCount: 1, activeSkillCount: 0 });
  });
});

describe("announcements", () => {
  function announcement(overrides: Partial<AnnouncementFormInput> = {}) {
    return announcementFormSchema.parse({
      title: "Scheduled maintenance",
      body: "FORGE is read-only on Sunday from 2:00 to 2:30 am.",
      audience: "ALL",
      level: "INFO",
      startsAt: toIstDateTimeInputValue(Date.now() - 2 * 60_000),
      endsAt: "",
      isActive: true,
      ...overrides,
    });
  }

  it("publishes, retargets, switches off and deletes announcements, refreshing the banner", async () => {
    const admin = actorFromUser(await createAdminUser());
    expect(await getActiveAnnouncements("FREELANCERS")).toEqual([]);

    const { id } = await announcementsAdmin.createAnnouncement(admin, announcement());
    expect((await getActiveAnnouncements("FREELANCERS")).map((item) => item.title)).toEqual(["Scheduled maintenance"]);

    await announcementsAdmin.updateAnnouncement(admin, { ...announcement({ audience: "CLIENTS", level: "WARNING" }), announcementId: id });
    expect(await getActiveAnnouncements("FREELANCERS")).toEqual([]);
    expect((await getActiveAnnouncements("CLIENTS"))[0]).toMatchObject({ level: "WARNING" });

    await announcementsAdmin.setAnnouncementActive(admin, { announcementId: id, isActive: false });
    expect(await getActiveAnnouncements("CLIENTS")).toEqual([]);
    const listed = await announcementsAdmin.listAdminAnnouncements(admin, PAGE);
    expect(listed.items[0]?.state).toBe("inactive");

    await announcementsAdmin.deleteAnnouncement(admin, id);
    expect(await AnnouncementModel.countDocuments()).toBe(0);
    const actions = (await AuditLogModel.find({ targetType: "announcement" }).sort({ createdAt: 1, _id: 1 }).lean()).map((entry) => entry.action);
    expect(actions).toEqual(["announcement.created", "announcement.updated", "announcement.deactivated", "announcement.deleted"]);
  });

  it("keeps scheduled and ended announcements out of the banner", async () => {
    const admin = actorFromUser(await createAdminUser());
    const hour = 60 * 60_000;
    await announcementsAdmin.createAnnouncement(admin, announcement({ title: "Coming soon", startsAt: toIstDateTimeInputValue(Date.now() + 2 * hour) }));
    await announcementsAdmin.createAnnouncement(
      admin,
      announcement({
        title: "Already over",
        startsAt: toIstDateTimeInputValue(Date.now() - 3 * hour),
        endsAt: toIstDateTimeInputValue(Date.now() - hour),
      }),
    );
    expect(await getActiveAnnouncements("ALL")).toEqual([]);
    const states = (await announcementsAdmin.listAdminAnnouncements(admin, PAGE)).items.map((item) => [item.title, item.state]);
    expect(states).toEqual([
      ["Coming soon", "scheduled"],
      ["Already over", "ended"],
    ]);
  });
});
