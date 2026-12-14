import { describe, expect, it } from "vitest";
import {
  clientChecklistItems,
  freelancerChecklistItems,
  scoreClientProfile,
  scoreFreelancerProfile,
  type ClientCompletionInput,
  type FreelancerCompletionInput,
} from "@/server/services/profile/completion";

const EMPTY_FREELANCER: FreelancerCompletionInput = {
  avatar: null,
  emailVerified: false,
  headline: "",
  bio: "",
  skillsCount: 0,
  hourlyRate: 0,
  languagesCount: 0,
  portfolioCount: 0,
  educationCount: 0,
  certificationsCount: 0,
};

const FULL_FREELANCER: FreelancerCompletionInput = {
  avatar: "/api/files/public/avatars/a.webp",
  emailVerified: true,
  headline: "Full-stack developer for small teams",
  bio: "x".repeat(200),
  skillsCount: 5,
  hourlyRate: 150_000,
  languagesCount: 1,
  portfolioCount: 1,
  educationCount: 0,
  certificationsCount: 1,
};

const EMPTY_CLIENT: ClientCompletionInput = {
  avatar: null,
  logo: null,
  emailVerified: false,
  companyName: "",
  description: null,
  website: null,
  industry: null,
  hiringPreferences: { categoriesCount: 0, hasTypicalBudget: false, hasPreferredExperience: false },
};

describe("profile completion weights", () => {
  it("add up to 100 for each role", () => {
    const sum = (items: { weight: number }[]) => items.reduce((total, item) => total + item.weight, 0);
    expect(sum(freelancerChecklistItems(EMPTY_FREELANCER))).toBe(100);
    expect(sum(clientChecklistItems(EMPTY_CLIENT))).toBe(100);
  });
});

describe("scoreFreelancerProfile", () => {
  it("scores an empty profile 0 and a complete one 100", () => {
    expect(scoreFreelancerProfile(EMPTY_FREELANCER).percent).toBe(0);
    const full = scoreFreelancerProfile(FULL_FREELANCER);
    expect(full.percent).toBe(100);
    expect(full.items.every((item) => item.done)).toBe(true);
    expect(full.items.map((item) => item.key)).toEqual([
      "avatar",
      "headline",
      "bio",
      "skills",
      "hourlyRate",
      "languages",
      "portfolio",
      "education",
      "emailVerified",
    ]);
  });

  it("needs a bio of 200 characters (ignoring surrounding spaces) and five skills", () => {
    const short = scoreFreelancerProfile({ ...FULL_FREELANCER, bio: `  ${"x".repeat(199)}  ` });
    expect(short.items.find((item) => item.key === "bio")?.done).toBe(false);
    expect(short.percent).toBe(85);
    const fewSkills = scoreFreelancerProfile({ ...FULL_FREELANCER, skillsCount: 4 });
    expect(fewSkills.items.find((item) => item.key === "skills")?.done).toBe(false);
    expect(fewSkills.percent).toBe(85);
  });

  it("counts education or a certification, and links every item to where it is fixed", () => {
    const withEducation = scoreFreelancerProfile({ ...FULL_FREELANCER, educationCount: 2, certificationsCount: 0 });
    expect(withEducation.items.find((item) => item.key === "education")?.done).toBe(true);
    const neither = scoreFreelancerProfile({ ...FULL_FREELANCER, educationCount: 0, certificationsCount: 0 });
    expect(neither.percent).toBe(90);
    for (const item of neither.items) expect(item.href.startsWith("/dashboard/")).toBe(true);
  });

  it("does not leak the weights in the public checklist shape", () => {
    const [first] = scoreFreelancerProfile(EMPTY_FREELANCER).items;
    expect(Object.keys(first ?? {}).sort()).toEqual(["done", "href", "key", "label"]);
  });
});

describe("scoreClientProfile", () => {
  it("scores an empty client 0 and a complete one 100", () => {
    expect(scoreClientProfile(EMPTY_CLIENT).percent).toBe(0);
    const full = scoreClientProfile({
      avatar: null,
      logo: "/api/files/public/logos/l.webp",
      emailVerified: true,
      companyName: "Saffron Labs",
      description: "We build tools for spice exporters.",
      website: null,
      industry: "Software",
      hiringPreferences: { categoriesCount: 0, hasTypicalBudget: true, hasPreferredExperience: false },
    });
    expect(full.percent).toBe(100);
    for (const item of full.items) expect(item.href.startsWith("/client/settings")).toBe(true);
  });

  it("accepts a personal photo instead of a logo and ignores blank text", () => {
    const result = scoreClientProfile({ ...EMPTY_CLIENT, avatar: "/api/files/public/avatars/a.webp", companyName: "   ", description: " " });
    expect(result.items.find((item) => item.key === "logo")?.done).toBe(true);
    expect(result.items.find((item) => item.key === "companyName")?.done).toBe(false);
    expect(result.percent).toBe(15);
  });
});
