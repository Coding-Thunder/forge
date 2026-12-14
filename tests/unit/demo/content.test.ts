import { describe, expect, it } from "vitest";
import { asciiLetters, fillTemplate, indefiniteArticle } from "@/server/seed/build/text";
import { CATEGORY_CONTENT, type CategoryContent } from "@/server/seed/content";
import { PORTFOLIO_CLIENTS } from "@/server/seed/content/clients";
import { isBlockedName, REGIONS } from "@/server/seed/content/people";
import { TAXONOMY } from "@/server/taxonomy-data";

const CATEGORY_SLUGS = new Set(TAXONOMY.map((category) => category.slug));
const SKILL_SLUGS = new Set(TAXONOMY.flatMap((category) => category.skills.map((skill) => skill.slug)));
const CONTENT: CategoryContent[] = [...CATEGORY_CONTENT.values()];

/** Every string in a content value (nested arrays and objects included). */
function strings(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (Array.isArray(value)) return value.flatMap(strings);
  if (value && typeof value === "object") return Object.values(value).flatMap(strings);
  return [];
}

describe("demo content catalogue", () => {
  it("covers every taxonomy category and only taxonomy categories", () => {
    expect([...CATEGORY_CONTENT.keys()].sort()).toEqual([...CATEGORY_SLUGS].sort());
    for (const [slug, content] of CATEGORY_CONTENT) expect(content.slug).toBe(slug);
  });

  it("references only skills and related categories that the taxonomy has", () => {
    for (const content of CONTENT) {
      for (const related of content.related) expect(CATEGORY_SLUGS.has(related), `${content.slug} → ${related}`).toBe(true);
      for (const job of content.jobs) {
        for (const skill of job.skills) expect(SKILL_SLUGS.has(skill), `${content.slug} job skill ${skill}`).toBe(true);
      }
      for (const project of content.portfolio) {
        for (const skill of project.skills) expect(SKILL_SLUGS.has(skill), `${content.slug} portfolio skill ${skill}`).toBe(true);
      }
    }
  });

  it("keeps job titles within the job form's limits and gives every job a budget that fits its type", () => {
    for (const content of CONTENT) {
      expect(content.jobs.length).toBeGreaterThan(0);
      for (const job of content.jobs) {
        for (const title of job.titles) {
          expect(title.length, title).toBeGreaterThanOrEqual(10);
          expect(title.length, title).toBeLessThanOrEqual(120);
        }
        if (job.budgetType !== "HOURLY") expect(job.fixed, job.titles[0]).toBeDefined();
        if (job.budgetType !== "FIXED") expect(job.hourly, job.titles[0]).toBeDefined();
        for (const range of [job.fixed, job.hourly]) {
          if (range) expect(range[0]).toBeLessThanOrEqual(range[1]);
        }
      }
    }
  });

  it("pairs every named portfolio client list with a portfolio project", () => {
    const titles = new Set(CONTENT.flatMap((content) => content.portfolio.map((project) => project.title)));
    for (const title of Object.keys(PORTFOLIO_CLIENTS)) expect(titles.has(title), title).toBe(true);
  });

  it("uses plain, calm writing: no exclamation marks and no payment guarantees", () => {
    const text = CONTENT.flatMap(strings);
    expect(text.filter((line) => line.includes("!"))).toEqual([]);
    expect(text.filter((line) => /\b(escrow|guarantee[ds]?|payment protection)\b/i.test(line))).toEqual([]);
  });
});

describe("demo names", () => {
  it("blocks well-known full names regardless of case", () => {
    expect(isBlockedName("Harry Kane")).toBe(true);
    expect(isBlockedName("harry kane")).toBe(true);
    expect(isBlockedName("Meera Iyer")).toBe(false);
  });

  it("has first and last names in every region, so blocked combinations can be redrawn", () => {
    for (const region of Object.values(REGIONS)) {
      expect(region.female.length + region.male.length).toBeGreaterThan(20);
      expect(region.last.length).toBeGreaterThan(10);
      expect(region.places.length).toBeGreaterThan(0);
    }
  });
});

describe("template text", () => {
  it("chooses the article by sound", () => {
    expect(indefiniteArticle("hour-long call")).toBe("an");
    expect(indefiniteArticle("UX designer")).toBe("a");
    expect(indefiniteArticle("SEO specialist")).toBe("an");
    expect(indefiniteArticle("university")).toBe("a");
    expect(indefiniteArticle("e-commerce brand")).toBe("an");
    expect(indefiniteArticle("web developer")).toBe("a");
  });

  it("fills placeholders, lowercases roles mid-sentence and fixes articles", () => {
    expect(fillTemplate("I'm a {role} based in {city}.", { role: "Web developer", city: "Pune" })).toBe("I'm a web developer based in Pune.");
    expect(fillTemplate("I'm a {role}.", { role: "AI engineer" })).toBe("I'm an AI engineer.");
    expect(fillTemplate("{role} with {years} of experience.", { role: "Data analyst", years: "6 years" })).toBe(
      "Data analyst with 6 years of experience.",
    );
    expect(fillTemplate("A {s1} audit.", { s1: "SEO" })).toBe("An SEO audit.");
    expect(fillTemplate("Hello {name}.", {})).toBe("Hello {name}.");
  });

  it("turns names into ASCII email parts", () => {
    expect(asciiLetters("D'Souza")).toBe("dsouza");
    expect(asciiLetters("Inès")).toBe("ines");
    expect(asciiLetters("Ng-Wei")).toBe("ngwei");
  });
});
