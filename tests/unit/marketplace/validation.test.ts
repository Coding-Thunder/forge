import { describe, expect, it } from "vitest";
import {
  countFreelancerFilters,
  countJobFilters,
  defaultJobSort,
  hasFreelancerFilters,
  hasJobFilters,
  parseFindWorkTab,
  parseFreelancerSearchParams,
  parseJobSearchParams,
  savedJobInputSchema,
  SEARCH_QUERY_MAX_LENGTH,
  SEARCH_SKILLS_MAX,
} from "@/lib/validation/marketplace";

const ID = "64b7f0c2a1b2c3d4e5f60718";

describe("parseJobSearchParams", () => {
  it("returns the defaults for an empty URL", () => {
    expect(parseJobSearchParams({})).toEqual({
      skills: [],
      experience: [],
      duration: [],
      engagement: [],
      sort: "newest",
      page: 1,
      pageSize: 20,
    });
  });

  it("reads every filter, converting rupees to paise", () => {
    const query = parseJobSearchParams({
      q: "  react dashboard  ",
      category: "Web-Development",
      skills: "react,node-js",
      type: "HOURLY",
      min: "500",
      max: "2000",
      experience: "ENTRY,EXPERT",
      duration: "LESS_THAN_1_MONTH",
      engagement: ["ONE_TIME", "LONG_TERM"],
      posted: "7d",
      sort: "budget_high",
      page: "3",
      pageSize: "10",
    });
    expect(query).toEqual({
      q: "react dashboard",
      category: "web-development",
      skills: ["react", "node-js"],
      budgetType: "HOURLY",
      budgetMin: 50_000,
      budgetMax: 200_000,
      experience: ["ENTRY", "EXPERT"],
      duration: ["LESS_THAN_1_MONTH"],
      engagement: ["ONE_TIME", "LONG_TERM"],
      postedWithin: "7d",
      sort: "budget_high",
      page: 3,
      pageSize: 10,
    });
  });

  it("ignores malformed and unknown values instead of failing", () => {
    const query = parseJobSearchParams({
      category: "not a slug!",
      skills: "React!,ok-skill,<script>",
      type: "MONTHLY",
      min: "-5",
      max: "abc",
      experience: "GURU,ENTRY",
      posted: "2y",
      sort: "cheapest",
      page: "0",
      pageSize: "-3",
    });
    expect(query.category).toBeUndefined();
    expect(query.skills).toEqual(["ok-skill"]);
    expect(query.budgetType).toBeUndefined();
    expect(query.budgetMin).toBeUndefined();
    expect(query.budgetMax).toBeUndefined();
    expect(query.experience).toEqual(["ENTRY"]);
    expect(query.postedWithin).toBeUndefined();
    expect(query.sort).toBe("newest");
    expect(query.page).toBe(1);
    expect(query.pageSize).toBe(20);
  });

  it("swaps a reversed budget range and treats zero as unset", () => {
    expect(parseJobSearchParams({ min: "5000", max: "100" })).toMatchObject({ budgetMin: 10_000, budgetMax: 500_000 });
    const zero = parseJobSearchParams({ min: "0", max: "100" });
    expect(zero.budgetMin).toBeUndefined();
    expect(zero.budgetMax).toBe(10_000);
  });

  it("bounds the page size at 50 and the page at 10,000", () => {
    expect(parseJobSearchParams({ pageSize: "500" }).pageSize).toBe(50);
    expect(parseJobSearchParams({ page: "10001" }).page).toBe(1);
    expect(parseJobSearchParams({ page: "10000" }).page).toBe(10_000);
  });

  it("cuts the search text and the skill list", () => {
    const long = "a".repeat(SEARCH_QUERY_MAX_LENGTH + 30);
    expect(parseJobSearchParams({ q: long }).q).toHaveLength(SEARCH_QUERY_MAX_LENGTH);
    const skills = Array.from({ length: SEARCH_SKILLS_MAX + 5 }, (_, index) => `skill-${index}`).join(",");
    expect(parseJobSearchParams({ skills }).skills).toHaveLength(SEARCH_SKILLS_MAX);
  });

  it("sorts by relevance only while searching", () => {
    expect(parseJobSearchParams({ q: "logo" }).sort).toBe("relevance");
    expect(parseJobSearchParams({ q: "logo", sort: "newest" }).sort).toBe("newest");
    expect(parseJobSearchParams({ sort: "relevance" }).sort).toBe("newest");
    expect(defaultJobSort(undefined)).toBe("newest");
    expect(defaultJobSort("logo")).toBe("relevance");
  });

  it("reads URLSearchParams, including repeated keys", () => {
    const query = parseJobSearchParams(new URLSearchParams("skills=react&skills=figma&experience=EXPERT&min=100"));
    expect(query).toMatchObject({ skills: ["react", "figma"], experience: ["EXPERT"], budgetMin: 10_000 });
  });

  it("counts filters without the search text", () => {
    const none = parseJobSearchParams({ q: "react" });
    expect(countJobFilters(none)).toBe(0);
    expect(hasJobFilters(none)).toBe(true);
    expect(hasJobFilters(parseJobSearchParams({}))).toBe(false);
    const many = parseJobSearchParams({ category: "design", skills: "figma", min: "100", max: "900", posted: "1d" });
    expect(countJobFilters(many)).toBe(4);
  });
});

describe("parseFreelancerSearchParams", () => {
  it("defaults to best match", () => {
    expect(parseFreelancerSearchParams({})).toEqual({
      skills: [],
      experience: [],
      availability: [],
      sort: "best_match",
      page: 1,
      pageSize: 20,
    });
  });

  it("reads the directory filters with rates in paise", () => {
    const query = parseFreelancerSearchParams({
      q: "copywriter",
      category: "writing",
      skills: "seo",
      experience: "EXPERT",
      min: "800",
      max: "300",
      availability: "AVAILABLE,LIMITED,SOON",
      country: "  India ",
      sort: "rate_low",
    });
    expect(query).toMatchObject({
      q: "copywriter",
      category: "writing",
      skills: ["seo"],
      experience: ["EXPERT"],
      rateMin: 30_000,
      rateMax: 80_000,
      availability: ["AVAILABLE", "LIMITED"],
      country: "India",
      sort: "rate_low",
    });
    expect(countFreelancerFilters(query)).toBe(6);
    expect(hasFreelancerFilters(parseFreelancerSearchParams({ q: "x" }))).toBe(true);
    expect(hasFreelancerFilters(parseFreelancerSearchParams({}))).toBe(false);
  });

  it("ignores an unknown sort", () => {
    expect(parseFreelancerSearchParams({ sort: "paid_first" }).sort).toBe("best_match");
  });
});

describe("parseFindWorkTab", () => {
  it("defaults to best matches", () => {
    expect(parseFindWorkTab({})).toBe("best");
    expect(parseFindWorkTab({ tab: "recent" })).toBe("recent");
    expect(parseFindWorkTab({ tab: "other" })).toBe("best");
  });
});

describe("savedJobInputSchema", () => {
  it("accepts an ObjectId and rejects anything else", () => {
    expect(savedJobInputSchema.parse({ jobId: ID.toUpperCase() })).toEqual({ jobId: ID });
    expect(savedJobInputSchema.safeParse({ jobId: "123" }).success).toBe(false);
    expect(savedJobInputSchema.safeParse({}).success).toBe(false);
  });
});
