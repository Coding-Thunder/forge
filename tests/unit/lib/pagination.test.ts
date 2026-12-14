import { describe, expect, it } from "vitest";
import { DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE, pageSkip, paginated, parsePageParams } from "@/lib/pagination";

describe("parsePageParams", () => {
  it("reads page and pageSize from URLSearchParams or a record", () => {
    expect(parsePageParams(new URLSearchParams("page=3&pageSize=10"))).toEqual({ page: 3, pageSize: 10 });
    expect(parsePageParams({ page: ["2", "9"], pageSize: "5" })).toEqual({ page: 2, pageSize: 5 });
  });

  it("falls back to defaults for missing or malformed values", () => {
    expect(parsePageParams({})).toEqual({ page: 1, pageSize: DEFAULT_PAGE_SIZE });
    expect(parsePageParams({ page: "0", pageSize: "-4" })).toEqual({ page: 1, pageSize: DEFAULT_PAGE_SIZE });
    expect(parsePageParams({ page: "abc" }, { pageSize: 12 })).toEqual({ page: 1, pageSize: 12 });
  });

  it("caps the page size and the page number", () => {
    expect(parsePageParams({ pageSize: "1000" }).pageSize).toBe(MAX_PAGE_SIZE);
    expect(parsePageParams({}, { pageSize: 500 }).pageSize).toBe(MAX_PAGE_SIZE);
    expect(parsePageParams({ page: "999999" }).page).toBe(10_000);
  });
});

describe("pageSkip and paginated", () => {
  it("computes the offset", () => {
    expect(pageSkip({ page: 1, pageSize: 20 })).toBe(0);
    expect(pageSkip({ page: 3, pageSize: 20 })).toBe(40);
  });

  it("wraps items with totals", () => {
    expect(paginated(["a", "b"], 41, { page: 3, pageSize: 20 })).toEqual({
      items: ["a", "b"],
      page: 3,
      pageSize: 20,
      total: 41,
      totalPages: 3,
    });
  });

  it("reports at least one page for an empty result", () => {
    expect(paginated([], 0, { page: 1, pageSize: 20 }).totalPages).toBe(1);
  });
});
