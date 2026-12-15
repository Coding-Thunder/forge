import { describe, expect, it } from "vitest";
import type { FreelancerSearchQuery } from "@/lib/validation/marketplace";
import type { FreelancerProfileAttrs } from "@/server/models/freelancer-profile";
import type { UserDocument } from "@/server/models/user";
import {
  listFeaturedFreelancers,
  listFreelancerCountries,
  searchFreelancers,
} from "@/server/services/marketplace/freelancers";
import type { FreelancerCardDTO } from "@/server/services/marketplace/types";
import {
  createClientUser,
  createFreelancerProfile,
  createFreelancerUser,
  createSkill,
  type UserOverrides,
} from "../../factories";
import { setupTestDatabase } from "../../helpers/db";
import { createTaxonomy, daysAgo, setDemoMode, viewerOf } from "./helpers";

setupTestDatabase();

function query(overrides: Partial<FreelancerSearchQuery> = {}): FreelancerSearchQuery {
  return { skills: [], experience: [], availability: [], sort: "best_match", page: 1, pageSize: 20, ...overrides };
}

/** A freelancer listed in the directory (PUBLIC profile with a headline and a rate) unless overridden. */
async function listedFreelancer(profile: Partial<FreelancerProfileAttrs> = {}, user: UserOverrides = {}): Promise<UserDocument> {
  const isDemo = profile.isDemo ?? false;
  const account = await createFreelancerUser({ isDemo, ...user });
  await createFreelancerProfile({ user: account._id, isDemo, ...profile });
  return account;
}

const headlines = (cards: FreelancerCardDTO[]) => cards.map((card) => card.headline);

describe("searchFreelancers", () => {
  it("lists only public profiles of active freelancers with a headline and a rate", async () => {
    const listed = await listedFreelancer({ headline: "Listed freelancer" });
    await listedFreelancer({ headline: "Private profile", visibility: "PRIVATE" });
    await listedFreelancer({ headline: "Suspended account" }, { status: "SUSPENDED" });
    await listedFreelancer({ headline: "Deactivated account" }, { status: "DEACTIVATED" });
    await listedFreelancer({ headline: "Deleted account" }, { deletedAt: new Date() });
    await listedFreelancer({ headline: "Account without a username" }, { username: null });
    await listedFreelancer({ headline: "", hourlyRate: 120_000 });
    await listedFreelancer({ headline: "No hourly rate", hourlyRate: 0 });
    const client = await createClientUser();
    await createFreelancerProfile({ user: client._id, headline: "Profile on a client account" });

    const result = await searchFreelancers(viewerOf(listed), query());
    expect(result.total).toBe(1);
    expect(result.items.map((card) => card.id)).toEqual([listed._id.toHexString()]);
  });

  it("maps cards with at most six skills and no paid marker", async () => {
    const taxonomy = await createTaxonomy();
    const extraSkills = await Promise.all(
      ["SQL", "Python", "Docker", "GraphQL"].map((name) => createSkill({ name, slug: name.toLowerCase(), category: taxonomy.web })),
    );
    const skills = [taxonomy.react, taxonomy.node, taxonomy.figma, ...extraSkills.map((skill) => skill._id)];
    const account = await listedFreelancer(
      {
        headline: "Full-stack engineer",
        hourlyRate: 180_000,
        skills,
        ratingAvg: 4.5,
        ratingCount: 8,
        jobsCompleted: 6,
        availability: "LIMITED",
        location: { city: "Kochi", country: "India" },
      },
      { fullName: "Meera Nair", avatar: "javascript:alert(1)" },
    );

    const [card] = (await searchFreelancers(null, query())).items;
    expect(card).toEqual({
      id: account._id.toHexString(),
      username: account.username,
      fullName: "Meera Nair",
      avatarUrl: null,
      headline: "Full-stack engineer",
      hourlyRate: 180_000,
      currency: "INR",
      ratingAvg: 4.5,
      ratingCount: 8,
      jobsCompleted: 6,
      skills: expect.any(Array),
      country: "India",
      availability: "LIMITED",
      isPro: false,
      isDemo: false,
    });
    expect(card?.skills.map((skill) => skill.slug)).toEqual(["react", "node-js", "figma", "sql", "python", "docker"]);
  });

  it("hides demo profiles while demo mode is off", async () => {
    await listedFreelancer({ headline: "Real freelancer" });
    await listedFreelancer({ headline: "Sample freelancer", isDemo: true });

    expect(headlines((await searchFreelancers(null, query({ sort: "newest" }))).items).sort()).toEqual([
      "Real freelancer",
      "Sample freelancer",
    ]);
    await setDemoMode(false);
    expect(headlines((await searchFreelancers(null, query())).items)).toEqual(["Real freelancer"]);
  });

  it("searches headlines and bios, headline matches first", async () => {
    await listedFreelancer({ headline: "Data analyst", bio: "I build reports and also set up Shopify analytics for small brands." });
    await listedFreelancer({ headline: "Shopify store designer" });
    await listedFreelancer({ headline: "Copywriter for product pages" });

    const result = await searchFreelancers(null, query({ q: "shopify" }));
    expect(headlines(result.items)).toEqual(["Shopify store designer", "Data analyst"]);
    expect(result.total).toBe(2);
  });

  it("applies the category, skill, experience, availability, rate and country filters", async () => {
    const taxonomy = await createTaxonomy();
    await listedFreelancer({
      headline: "Senior React developer",
      primaryCategory: taxonomy.web,
      skills: [taxonomy.react],
      experienceLevel: "EXPERT",
      availability: "AVAILABLE",
      hourlyRate: 250_000,
      location: { city: "Pune", country: "India" },
    });
    await listedFreelancer({
      headline: "Product designer",
      primaryCategory: taxonomy.design,
      skills: [taxonomy.figma],
      experienceLevel: "INTERMEDIATE",
      availability: "UNAVAILABLE",
      hourlyRate: 90_000,
      location: { city: "Nairobi", country: "Kenya" },
    });
    await listedFreelancer({
      headline: "Junior Node.js developer",
      primaryCategory: taxonomy.web,
      skills: [taxonomy.node],
      experienceLevel: "ENTRY",
      availability: "LIMITED",
      hourlyRate: 50_000,
      location: { city: "Leeds", country: "United Kingdom" },
    });

    const search = async (overrides: Partial<FreelancerSearchQuery>) =>
      headlines((await searchFreelancers(null, query({ sort: "rate_high", ...overrides }))).items);

    expect(await search({ category: taxonomy.webSlug })).toEqual(["Senior React developer", "Junior Node.js developer"]);
    expect(await search({ skills: [taxonomy.figmaSlug, taxonomy.nodeSlug] })).toEqual(["Product designer", "Junior Node.js developer"]);
    expect(await search({ experience: ["EXPERT", "ENTRY"] })).toEqual(["Senior React developer", "Junior Node.js developer"]);
    expect(await search({ availability: ["LIMITED"] })).toEqual(["Junior Node.js developer"]);
    expect(await search({ rateMin: 60_000, rateMax: 100_000 })).toEqual(["Product designer"]);
    expect(await search({ rateMin: 200_000 })).toEqual(["Senior React developer"]);
    expect(await search({ rateMax: 60_000 })).toEqual(["Junior Node.js developer"]);
    expect(await search({ country: "india" })).toEqual(["Senior React developer"]);
    expect(await search({ country: "UNITED KINGDOM" })).toEqual(["Junior Node.js developer"]);
    expect(await search({ country: "Ind.a" })).toEqual([]);
    expect(await search({ country: "Ind" })).toEqual([]);
    expect(await search({ category: "no-such-category" })).toEqual([]);
    expect(await search({ skills: ["no-such-skill"] })).toEqual([]);
  });

  it("sorts by weighted rating, rating, rate and join date", async () => {
    await listedFreelancer({ headline: "One perfect review", ratingAvg: 5, ratingCount: 1, hourlyRate: 300_000 }, { createdAt: daysAgo(1) });
    await listedFreelancer({ headline: "Many strong reviews", ratingAvg: 4.6, ratingCount: 40, hourlyRate: 150_000 }, { createdAt: daysAgo(90) });
    await listedFreelancer({ headline: "Some good reviews", ratingAvg: 4, ratingCount: 10, hourlyRate: 80_000 }, { createdAt: daysAgo(30) });
    await listedFreelancer({ headline: "New, complete profile", hourlyRate: 120_000 }, { createdAt: daysAgo(2), profileCompletion: 90 });
    await listedFreelancer({ headline: "New, sparse profile", hourlyRate: 60_000 }, { createdAt: daysAgo(3), profileCompletion: 40 });

    const sorted = async (sort: FreelancerSearchQuery["sort"]) => headlines((await searchFreelancers(null, query({ sort }))).items);

    expect(await sorted("best_match")).toEqual([
      "Many strong reviews",
      "Some good reviews",
      "One perfect review",
      "New, complete profile",
      "New, sparse profile",
    ]);
    expect((await sorted("rating")).slice(0, 3)).toEqual(["One perfect review", "Many strong reviews", "Some good reviews"]);
    expect(await sorted("rate_low")).toEqual([
      "New, sparse profile",
      "Some good reviews",
      "New, complete profile",
      "Many strong reviews",
      "One perfect review",
    ]);
    expect((await sorted("rate_high"))[0]).toBe("One perfect review");
    expect(await sorted("newest")).toEqual([
      "One perfect review",
      "New, complete profile",
      "New, sparse profile",
      "Some good reviews",
      "Many strong reviews",
    ]);
  });

  it("pages through results without overlap and bounds the page size", async () => {
    for (let n = 1; n <= 5; n += 1) await listedFreelancer({ headline: `Same rate freelancer ${n}`, hourlyRate: 100_000 });

    const pages = await Promise.all([1, 2, 3].map((page) => searchFreelancers(null, query({ sort: "rate_low", page, pageSize: 2 }))));
    expect(pages.map((page) => page.items.length)).toEqual([2, 2, 1]);
    expect(pages[0]?.total).toBe(5);
    expect(pages[0]?.totalPages).toBe(3);
    expect(new Set(pages.flatMap((page) => page.items.map((card) => card.id))).size).toBe(5);

    const capped = await searchFreelancers(null, query({ pageSize: 500 }));
    expect(capped.pageSize).toBe(50);
    expect(capped.items).toHaveLength(5);
  });
});

describe("listFeaturedFreelancers", () => {
  it("returns the best weighted ratings first, within the limit", async () => {
    await listedFreelancer({ headline: "One perfect review", ratingAvg: 5, ratingCount: 1 });
    await listedFreelancer({ headline: "Many strong reviews", ratingAvg: 4.6, ratingCount: 40 });
    await listedFreelancer({ headline: "Some good reviews", ratingAvg: 4, ratingCount: 10 });
    await listedFreelancer({ headline: "Private top freelancer", ratingAvg: 5, ratingCount: 90, visibility: "PRIVATE" });

    expect(headlines(await listFeaturedFreelancers(2))).toEqual(["Many strong reviews", "Some good reviews"]);
    expect(headlines(await listFeaturedFreelancers(10))).toEqual(["Many strong reviews", "Some good reviews", "One perfect review"]);
    expect(await listFeaturedFreelancers(0)).toEqual([]);
  });

  it("ranks genuine profiles before samples and leaves samples out while demo mode is off", async () => {
    await listedFreelancer({ headline: "Sample top freelancer", ratingAvg: 4.9, ratingCount: 50, isDemo: true });
    await listedFreelancer({ headline: "Real freelancer", ratingAvg: 4, ratingCount: 3 });

    expect(headlines(await listFeaturedFreelancers(5))).toEqual(["Real freelancer", "Sample top freelancer"]);
    await setDemoMode(false);
    expect(headlines(await listFeaturedFreelancers(5))).toEqual(["Real freelancer"]);
  });
});

describe("listFreelancerCountries", () => {
  it("lists the countries of listed freelancers once each, sorted", async () => {
    await listedFreelancer({ location: { city: "Pune", country: "India" } });
    await listedFreelancer({ location: { city: "Chennai", country: "india" } });
    await listedFreelancer({ location: { city: "Nairobi", country: "Kenya" } });
    await listedFreelancer({ location: { city: "Leeds", country: "United Kingdom" }, visibility: "PRIVATE" });
    await listedFreelancer({ location: { city: "Lisbon", country: "Portugal" }, isDemo: true });

    expect(await listFreelancerCountries()).toEqual(["India", "Kenya", "Portugal"]);
    await setDemoMode(false);
    expect(await listFreelancerCountries()).toEqual(["India", "Kenya"]);
  });
});
