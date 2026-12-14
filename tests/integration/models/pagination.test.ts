import { describe, expect, it } from "vitest";
import { paginateModel } from "@/server/db/pagination";
import { CategoryModel } from "@/server/models/category";
import { setupTestDatabase } from "../../helpers/db";

setupTestDatabase();

async function seedCategories(count: number, order: (index: number) => number = (index) => index) {
  await CategoryModel.insertMany(
    Array.from({ length: count }, (_, index) => ({
      name: `Category ${String(index + 1).padStart(2, "0")}`,
      slug: `category-${index + 1}`,
      icon: "briefcase",
      order: order(index),
      isActive: index % 5 !== 4,
    })),
  );
}

describe("paginateModel", () => {
  it("returns the requested page with totals, mapped to DTOs", async () => {
    await seedCategories(23);
    const page = await paginateModel(
      CategoryModel,
      {},
      { params: { page: 2, pageSize: 10 }, sort: { order: 1 }, map: (doc) => ({ id: doc._id.toHexString(), slug: doc.slug }) },
    );
    expect(page.total).toBe(23);
    expect(page.totalPages).toBe(3);
    expect(page.page).toBe(2);
    expect(page.items.map((item) => item.slug)).toEqual(Array.from({ length: 10 }, (_, index) => `category-${index + 11}`));
  });

  it("applies the filter to both the count and the items", async () => {
    await seedCategories(20);
    const page = await paginateModel(
      CategoryModel,
      { isActive: true },
      { params: { page: 1, pageSize: 50 }, sort: { order: -1 }, map: (doc) => doc.order },
    );
    expect(page.total).toBe(16);
    expect(page.items).toHaveLength(16);
    expect(page.items[0]).toBe(18);
  });

  it("pages deterministically when sort values tie", async () => {
    await seedCategories(12, () => 0);
    const seen: string[] = [];
    for (const pageNumber of [1, 2, 3]) {
      const page = await paginateModel(
        CategoryModel,
        {},
        { params: { page: pageNumber, pageSize: 5 }, sort: { order: 1 }, map: (doc) => doc.slug },
      );
      seen.push(...page.items);
    }
    expect(seen).toHaveLength(12);
    expect(new Set(seen).size).toBe(12);
  });

  it("supports projections and returns an empty page past the end", async () => {
    await seedCategories(3);
    const page = await paginateModel(
      CategoryModel,
      {},
      {
        params: { page: 4, pageSize: 2 },
        sort: { order: 1 },
        projection: { slug: 1 },
        map: (doc) => doc,
      },
    );
    expect(page).toMatchObject({ items: [], total: 3, totalPages: 2, page: 4 });

    const first = await paginateModel(
      CategoryModel,
      {},
      { params: { page: 1, pageSize: 1 }, sort: { order: 1 }, projection: { slug: 1 }, map: (doc) => doc },
    );
    expect(Object.keys(first.items[0] ?? {}).sort()).toEqual(["_id", "slug"]);
  });
});
