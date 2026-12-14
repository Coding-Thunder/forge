import { describe, expect, it } from "vitest";
import { supportsTransactions } from "@/server/db/connect";
import { withTransaction } from "@/server/db/transaction";
import { CategoryModel } from "@/server/models/category";
import { SkillModel } from "@/server/models/skill";
import { setupTestDatabase } from "../../helpers/db";
import { catchError } from "../../helpers/errors";

setupTestDatabase();

describe("withTransaction on the test replica set", () => {
  it("runs with a session", async () => {
    expect(await supportsTransactions()).toBe(true);
    const sessionSeen = await withTransaction(async (session) => session !== null && session.inTransaction());
    expect(sessionSeen).toBe(true);
  });

  it("commits every write together", async () => {
    const skillId = await withTransaction(async (session) => {
      const [category] = await CategoryModel.create(
        [{ name: "Legal", slug: "legal", icon: "scale" }],
        { session },
      );
      if (!category) throw new Error("category not created");
      const [skill] = await SkillModel.create([{ name: "Contract drafting", slug: "contract-drafting", category: category._id }], {
        session,
      });
      if (!skill) throw new Error("skill not created");
      return skill._id;
    });
    expect(await CategoryModel.countDocuments({ slug: "legal" })).toBe(1);
    expect(await SkillModel.exists({ _id: skillId })).toBeTruthy();
  });

  it("rolls every write back when the callback throws", async () => {
    const failure = new Error("second write failed");
    const error = await catchError(
      withTransaction(async (session) => {
        const [category] = await CategoryModel.create([{ name: "Legal", slug: "legal", icon: "scale" }], { session });
        if (!category) throw new Error("category not created");
        await SkillModel.create([{ name: "Contract review", slug: "contract-review", category: category._id }], {
          session,
        });
        throw failure;
      }),
    );
    expect(error).toBe(failure);
    expect(await CategoryModel.countDocuments()).toBe(0);
    expect(await SkillModel.countDocuments()).toBe(0);
  });

  it("rolls back when a unique index rejects a later write", async () => {
    await CategoryModel.create({ name: "Design", slug: "design", icon: "palette" });
    const error = await catchError(
      withTransaction(async (session) => {
        await CategoryModel.create([{ name: "Writing", slug: "writing", icon: "pen-line" }], { session });
        await CategoryModel.create([{ name: "Design again", slug: "design", icon: "palette" }], { session });
      }),
    );
    expect(error).toMatchObject({ code: 11000 });
    expect(await CategoryModel.exists({ slug: "writing" })).toBeNull();
  });
});
