import { describe, expect, it } from "vitest";
import { LIMITS } from "@/lib/domain/limits";
import { ASKS_FOR_EXPERIENCE, SAYS_ONGOING, SETS_LIMITED_TERM } from "@/server/seed/build/market";
import { asciiLetters, fillTemplate, inClientVoice, indefiniteArticle } from "@/server/seed/build/text";
import { CATEGORY_CONTENT, lowerFirst, ROLE_SKILLS, TOOL_SKILLS, type CategoryContent } from "@/server/seed/content";
import { JOB_CLOSINGS, MULTI_HIRE_LINES } from "@/server/seed/content/catalog";
import { CLIENT_DESCRIPTION_CLOSERS, SOLO_DESCRIPTION_CLOSERS } from "@/server/seed/content/companies";
import { PORTFOLIO_CLIENTS, portfolioClients } from "@/server/seed/content/clients";
import { isBlockedName, REGIONS } from "@/server/seed/content/people";
import { reviewComment } from "@/server/seed/content/reviews";
import { Random } from "@/server/seed/random";
import { newWritingUsage } from "@/server/seed/variety";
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

/** Every repeat of a value that appeared before (empty when all differ). */
function repeated(values: readonly string[]): string[] {
  const seen = new Set<string>();
  const repeats: string[] = [];
  for (const value of values) {
    if (seen.has(value)) repeats.push(value);
    seen.add(value);
  }
  return repeats;
}

/** Words a sample review never uses: it says nothing about payments or earnings and claims nothing was verified. */
const REVIEW_CLAIMS = /\b(paid|pay|payments?|earn(ed|ings)?|invoices?|refunds?|verified|escrow|guarantee[ds]?)\b/i;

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

  it("never gives two job templates or two portfolio projects the same title, so every variant counts", () => {
    expect(repeated(CONTENT.flatMap((content) => content.jobs.flatMap((job) => job.titles)))).toEqual([]);
    expect(repeated(CONTENT.flatMap((content) => content.portfolio.flatMap((project) => [project.title, ...project.titles])))).toEqual([]);
    for (const content of CONTENT) expect(repeated(content.headlines), content.slug).toEqual([]);
  });

  it("keeps portfolio title variants within the portfolio form's limits for every client, never opening with the client", () => {
    for (const content of CONTENT) {
      for (const project of content.portfolio) {
        expect(project.titles.length, project.title).toBeGreaterThanOrEqual(5);
        for (const title of project.titles) {
          expect(title.startsWith("{client}"), title).toBe(false);
          expect(title.replaceAll("{client}", ""), title).not.toMatch(/\{\w+\}/);
          for (const client of portfolioClients(project.title)) {
            const filled = fillTemplate(title, { client });
            expect(filled.length, filled).toBeGreaterThanOrEqual(3);
            expect(filled.length, filled).toBeLessThanOrEqual(LIMITS.portfolio.titleMax);
          }
        }
      }
    }
  });

  it("names every job template's work the way a review does mid-sentence", () => {
    for (const content of CONTENT) {
      for (const job of content.jobs) expect(job.projectNoun, job.titles[0]).toMatch(/^the \S/);
    }
  });

  it("gives templates that never run long-term no title that says the work continues, so the title picker can use every one", () => {
    // Only these durations can make a long-term job (engagementFor, build/market.ts); other jobs put such titles last.
    const LONG_DURATIONS: ReadonlySet<string> = new Set(["THREE_TO_SIX_MONTHS", "MORE_THAN_SIX_MONTHS"]);
    for (const content of CONTENT) {
      for (const job of content.jobs) {
        if (job.durations.some((duration) => LONG_DURATIONS.has(duration))) continue;
        expect(job.titles.filter((title) => SAYS_ONGOING.test(title)), job.titles[0]).toEqual([]);
      }
    }
  });

  it("recognises a title that says the work continues, however it is spelt", () => {
    for (const title of ["E-commerce customer support, long term", "Long-term web developer", "Ongoing IT support", "Part-time bookkeeper", "Monthly IT support retainer", "Personal assistant, 15 hours a week"]) {
      expect(SAYS_ONGOING.test(title), title).toBe(true);
    }
    for (const title of ["Automate our marketing reports in Looker Studio", "One-day studio shoot for a weekend sale", "Recruiter to hire backend engineers in two months"]) {
      expect(SAYS_ONGOING.test(title), title).toBe(false);
    }
  });

  it("recognises a title that sets a limited term, which never goes on long-term work", () => {
    for (const title of [
      "Interim product manager for the next few months",
      "Help for a few weeks with our launch",
      "Linux administrator for a one-off security and backup project",
      "Technical project manager for a three-month launch",
      "Recruiter to hire backend engineers in two months",
      "Six-week design sprint",
      "Temporary bookkeeper for 6 months",
    ]) {
      expect(SETS_LIMITED_TERM.test(title), title).toBe(true);
    }
    for (const title of ["Ongoing IT support for a small company", "Personal assistant for a busy consultant, 15 hours a week", "Graphic designer for 15 to 20 posts a month", "Payroll set-up and monthly runs"]) {
      expect(SETS_LIMITED_TERM.test(title), title).toBe(false);
    }
  });

  it("gives templates that always run long-term no title that sets a limited term", () => {
    for (const content of CONTENT) {
      for (const job of content.jobs) {
        if (job.durations.some((duration) => duration !== "MORE_THAN_SIX_MONTHS")) continue;
        expect(job.titles.filter((title) => SETS_LIMITED_TERM.test(title)), job.titles[0]).toEqual([]);
      }
    }
  });

  it("uses plain, calm writing: no exclamation marks and no payment guarantees", () => {
    const text = CONTENT.flatMap(strings);
    expect(text.filter((line) => line.includes("!"))).toEqual([]);
    expect(text.filter((line) => /\b(escrow|guarantee[ds]?|payment protection)\b/i.test(line))).toEqual([]);
  });
});

describe("review comments", () => {
  const DIRECTIONS = ["CLIENT_TO_FREELANCER", "FREELANCER_TO_CLIENT"] as const;
  /** Fewest different comments each rating band can write before one repeats. */
  const BAND_SIZES = { 1: 12, 2: 16, 3: 50, 4: 100, 5: 300 } as const;

  it("never repeats a comment while combinations remain, and leaves no placeholder or claim in it", () => {
    for (const direction of DIRECTIONS) {
      for (const rating of [1, 2, 3, 4, 5] as const) {
        const rng = new Random(`comments:${direction}:${rating}`);
        const usage = newWritingUsage();
        const comments = Array.from({ length: BAND_SIZES[rating] }, () =>
          reviewComment(rng, direction, rating, { name: "Meera", project: "the dashboard rebuild" }, usage),
        );
        expect(repeated(comments), `${direction} ${rating}`).toEqual([]);
        for (const comment of comments) {
          expect(comment).not.toMatch(/[{}!]/);
          expect(comment.split("Meera").length, comment).toBeLessThanOrEqual(2);
          expect(comment.split("the dashboard rebuild").length, comment).toBeLessThanOrEqual(2);
          expect(comment, comment).not.toMatch(REVIEW_CLAIMS);
          expect(comment.length).toBeLessThanOrEqual(LIMITS.review.commentMax);
        }
      }
    }
  });

  it("never makes the project the subject of is, was or has, which a plural project noun would break", () => {
    // "Everything I needed for the case studies was ready" is fine; "but the case studies was harder" is not.
    const SINGULAR_VERB_AFTER_PROJECT = /(?:^|[.,] |\bbut |\bUnfortunately,? )the case studies (?:is|was|has)\b/;
    for (const direction of DIRECTIONS) {
      for (const rating of [1, 2, 3, 4, 5] as const) {
        const rng = new Random(`plural:${direction}:${rating}`);
        const usage = newWritingUsage();
        for (let count = 0; count < BAND_SIZES[rating]; count += 1) {
          const comment = reviewComment(rng, direction, rating, { name: "Meera", project: "the case studies" }, usage);
          expect(comment, comment).not.toMatch(SINGULAR_VERB_AFTER_PROJECT);
        }
      }
    }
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
    expect(indefiniteArticle("UI/UX designer")).toBe("a");
  });

  it("fills placeholders, lowercases roles mid-sentence and fixes articles", () => {
    expect(fillTemplate("I'm a {role} based in {city}.", { role: "Web developer", city: "Pune" })).toBe("I'm a web developer based in Pune.");
    expect(fillTemplate("I'm a {role}.", { role: "AI engineer" })).toBe("I'm an AI engineer.");
    expect(fillTemplate("I'm a {role}.", { role: "DevOps engineer" })).toBe("I'm a DevOps engineer.");
    expect(fillTemplate("Experienced {role}.", { role: "Flutter developer" })).toBe("Experienced Flutter developer.");
    expect(fillTemplate("{role} with {years} of experience.", { role: "Data analyst", years: "6 years" })).toBe(
      "Data analyst with 6 years of experience.",
    );
    expect(fillTemplate("A {s1} audit.", { s1: "SEO" })).toBe("An SEO audit.");
    expect(fillTemplate("Hello {name}.", {})).toBe("Hello {name}.");
  });

  it("writes skill names in lower case mid-sentence unless they are names, and keeps the capital where a sentence starts", () => {
    expect(fillTemplate("I work with {s1}, {t1} and {p1}.", { s1: "Endpoint management", t1: "Adobe Photoshop", p1: "In-app purchases" })).toBe(
      "I work with endpoint management, Adobe Photoshop and in-app purchases.",
    );
    expect(fillTemplate("{s1} and {s2} are the core of my work.", { s1: "Payroll processing", s2: "GST returns" })).toBe(
      "Payroll processing and GST returns are the core of my work.",
    );
    expect(fillTemplate("Bookkeeper: {s1}, {s2} ({s3})", { s1: "Payroll processing", s2: "Node.js", s3: "Bank reconciliation" })).toBe(
      "Bookkeeper: Payroll processing, Node.js (bank reconciliation)",
    );
  });

  it("lowercases a plain first word only", () => {
    expect(lowerFirst("Web developer")).toBe("web developer");
    expect(lowerFirst("E-commerce marketing")).toBe("e-commerce marketing");
    expect(lowerFirst("UI/UX designer")).toBe("UI/UX designer");
    expect(lowerFirst("React Native developer")).toBe("React Native developer");
    expect(lowerFirst("iOS developer")).toBe("iOS developer");
    expect(lowerFirst("Adobe Photoshop")).toBe("Adobe Photoshop");
    expect(lowerFirst("Wi-Fi network setup")).toBe("Wi-Fi network setup");
    expect(lowerFirst("Go (Golang)")).toBe("Go (Golang)");
    expect(lowerFirst("Hindi to English translation")).toBe("Hindi to English translation");
    expect(lowerFirst("Endpoint management")).toBe("endpoint management");
    expect(lowerFirst("In-app purchases")).toBe("in-app purchases");
  });

  it("turns names into ASCII email parts", () => {
    expect(asciiLetters("D'Souza")).toBe("dsouza");
    expect(asciiLetters("Inès")).toBe("ines");
    expect(asciiLetters("Ng-Wei")).toBe("ngwei");
  });
});

describe("role skills", () => {
  const CATEGORY_SKILLS = new Map(TAXONOMY.map((category) => [category.slug, new Set(category.skills.map((skill) => skill.slug))]));

  it("names only catalogue roles, each with skills of its own category", () => {
    for (const [slug, roles] of ROLE_SKILLS) {
      const content = CATEGORY_CONTENT.get(slug);
      expect(content, slug).toBeDefined();
      for (const [role, skills] of Object.entries(roles)) {
        expect(content?.roles, `${slug}: ${role}`).toContain(role);
        expect(skills.length, `${slug}: ${role}`).toBeGreaterThan(0);
        for (const skill of skills) expect(CATEGORY_SKILLS.get(slug)?.has(skill), `${slug}: ${role}: ${skill}`).toBe(true);
      }
    }
  });

  it("lists only taxonomy skills as tools", () => {
    expect([...TOOL_SKILLS].filter((slug) => !SKILL_SLUGS.has(slug))).toEqual([]);
  });

  it("gives every category headline and bio patterns that need neither a tool nor a practice, so every profile can fill one", () => {
    const typed = /\{[tp][1-3]\}/;
    for (const content of CONTENT) {
      for (const [field, patterns] of [
        ["headlines", content.headlines],
        ["bioOpeners", content.bioOpeners],
        ["bioWork", content.bioWork],
      ] as const) {
        expect(
          patterns.some((pattern) => !typed.test(pattern)),
          `${content.slug}: ${field}`,
        ).toBe(true);
      }
    }
  });
});

describe("client voice", () => {
  it("tells a person hiring for themselves from a company", () => {
    expect(inClientVoice("Tell me what you would do first.", true)).toBe(true);
    expect(inClientVoice("Tell us what you would do first.", true)).toBe(false);
    expect(inClientVoice("We will have a short call before deciding.", false)).toBe(true);
    expect(inClientVoice("I will have a short call before deciding.", false)).toBe(false);
    expect(inClientVoice("Please include an estimate, i.e. a range.", false)).toBe(true);
  });

  it("gives each voice several closings and lines for several hires", () => {
    for (const solo of [true, false]) {
      expect(JOB_CLOSINGS.filter((line) => inClientVoice(line, solo)).length, `solo: ${solo}`).toBeGreaterThanOrEqual(4);
      expect(MULTI_HIRE_LINES.filter((line) => inClientVoice(line, solo)).length, `solo: ${solo}`).toBeGreaterThanOrEqual(2);
    }
    expect(MULTI_HIRE_LINES.filter((line) => !line.includes("{n}"))).toEqual([]);
  });

  it("closes a company's description with \"we\" and a person's with \"I\"", () => {
    expect(CLIENT_DESCRIPTION_CLOSERS.filter((line) => !inClientVoice(line, false))).toEqual([]);
    expect(SOLO_DESCRIPTION_CLOSERS.filter((line) => !inClientVoice(line, true))).toEqual([]);
  });

  it("leaves every job template a requirement an entry-level freelancer can meet", () => {
    for (const content of CONTENT) {
      for (const job of content.jobs) {
        expect(job.requirements.filter((line) => !ASKS_FOR_EXPERIENCE.test(line)).length, `${content.slug}: ${job.titles[0]}`).toBeGreaterThanOrEqual(1);
      }
    }
  });
});

describe("job openings", () => {
  const SUMMARIES = CONTENT.flatMap((content) => content.jobs.flatMap((job) => job.summaries.map((summary) => ({ slug: content.slug, summary }))));

  it("gives every job template five openings, so listings and related jobs rarely open alike", () => {
    for (const content of CONTENT) {
      for (const job of content.jobs) expect(job.summaries, `${content.slug}: ${job.titles[0]}`).toHaveLength(5);
    }
  });

  it("starts every opening differently, since job cards show only its first words", () => {
    expect(repeated(SUMMARIES.map(({ summary }) => summary.slice(0, 60)))).toEqual([]);
  });

  it("writes openings of one or two sentences, without placeholders", () => {
    for (const { slug, summary } of SUMMARIES) {
      expect(summary.length, `${slug}: ${summary}`).toBeGreaterThanOrEqual(90);
      expect(summary.length, `${slug}: ${summary}`).toBeLessThanOrEqual(260);
      expect(summary, slug).not.toMatch(/[{}]/);
    }
  });

  it("leaves every template at least four openings an entry-level job can take", () => {
    for (const content of CONTENT) {
      for (const job of content.jobs) {
        const fitting = job.summaries.filter((summary) => !/\b(experienced|expert|senior)\b/i.test(summary));
        expect(fitting.length, `${content.slug}: ${job.titles[0]}`).toBeGreaterThanOrEqual(4);
      }
    }
  });
});
