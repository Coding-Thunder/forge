import { Types } from "mongoose";
import { describe, expect, it } from "vitest";
import type { FreelancerProfileAttrs } from "@/server/models/freelancer-profile";
import { PortfolioProjectModel } from "@/server/models/portfolio-project";
import { ReviewModel } from "@/server/models/review";
import type { UserDocument } from "@/server/models/user";
import {
  getPublicFreelancerProfile,
  getPublicFreelancerSummary,
  PROFILE_REVIEWS_PAGE_SIZE,
} from "@/server/services/profile/public";
import {
  createAdminUser,
  createClientUser,
  createContract,
  createFreelancerProfile,
  createFreelancerUser,
  createPortfolioProject,
  createReview,
  type UserOverrides,
} from "../../factories";
import { setupTestDatabase } from "../../helpers/db";
import { createTaxonomy, daysAgo, setDemoMode, viewerOf } from "./helpers";

setupTestDatabase();

async function freelancerWithProfile(profile: Partial<FreelancerProfileAttrs> = {}, user: UserOverrides = {}): Promise<UserDocument> {
  const isDemo = profile.isDemo ?? false;
  const account = await createFreelancerUser({ isDemo, ...user });
  await createFreelancerProfile({ user: account._id, isDemo, ...profile });
  return account;
}

function imageRef(url: string, mimeType = "image/png") {
  return { file: new Types.ObjectId(), url, name: url.split("/").pop() ?? "image", size: 4096, mimeType };
}

function username(user: UserDocument): string {
  if (!user.username) throw new Error("The fixture user has no username");
  return user.username;
}

describe("getPublicFreelancerProfile", () => {
  it("returns the profile, portfolio, client reviews and stats", async () => {
    const taxonomy = await createTaxonomy();
    const freelancer = await freelancerWithProfile(
      {
        headline: "Analytics engineer for growing retailers",
        bio: "I build data pipelines and dashboards.",
        hourlyRate: 220_000,
        primaryCategory: taxonomy.web,
        skills: [taxonomy.react, taxonomy.node],
        experienceLevel: "EXPERT",
        yearsExperience: 7,
        availability: "LIMITED",
        location: { city: "Pune", country: "India" },
        education: [{ school: "University of Pune", degree: "BSc Statistics", from: 2010, to: 2013 }],
        certifications: [{ name: "Cloud data engineer", issuer: null, year: 2021 }],
        links: { website: "https://ananya.example", github: "https://github.com/ananya-example", linkedin: null, portfolio: null },
        ratingAvg: 4.5,
        ratingCount: 2,
        jobsCompleted: 3,
      },
      { fullName: "Ananya Rao", avatar: "https://cdn.example/avatar.png", lastActiveAt: daysAgo(3) },
    );

    const showcase = await createPortfolioProject({
      freelancer: freelancer._id,
      title: "Inventory dashboard",
      category: taxonomy.web,
      skills: [taxonomy.react],
      images: [
        imageRef("/api/files/public/portfolio/dashboard.png"),
        imageRef("//evil.example/tracker.png"),
        imageRef("/api/files/public/portfolio/brief.pdf", "application/pdf"),
      ],
      link: "https://example.com/case-study",
      completedAt: daysAgo(40),
      createdAt: daysAgo(2),
    });
    const legacy = await createPortfolioProject({ freelancer: freelancer._id, title: "Older project", createdAt: daysAgo(30) });
    // Stored before link validation existed: must not be rendered as a link.
    await PortfolioProjectModel.collection.updateOne({ _id: legacy._id }, { $set: { link: "javascript:alert(1)" } });
    await createPortfolioProject({ freelancer: freelancer._id, title: "Deleted project", deletedAt: new Date() });

    const contract = await createContract({ freelancer: freelancer._id, title: "Sales dashboard build", status: "COMPLETED" });
    const review = await createReview({ contract: contract._id, rating: 4, comment: "Clear updates every week." });
    // The freelancer's own review of the client is not shown on their profile.
    await createReview({ contract: contract._id, reviewer: freelancer._id });
    const sampleContract = await createContract({ freelancer: freelancer._id, status: "COMPLETED", isDemo: true });
    await createReview({ contract: sampleContract._id, isDemo: true });
    const removedContract = await createContract({ freelancer: freelancer._id, status: "COMPLETED" });
    await createReview({ contract: removedContract._id, deletedAt: new Date() });

    const viewer = viewerOf(await createFreelancerUser());
    const profile = await getPublicFreelancerProfile(username(freelancer), viewer);
    expect(profile).not.toBeNull();
    expect(profile?.user).toEqual({
      id: freelancer._id.toHexString(),
      username: freelancer.username,
      fullName: "Ananya Rao",
      avatarUrl: "https://cdn.example/avatar.png",
      memberSince: freelancer.createdAt.toISOString(),
    });
    expect(profile?.profile).toMatchObject({
      headline: "Analytics engineer for growing retailers",
      hourlyRate: 220_000,
      currency: "INR",
      experienceLevel: "EXPERT",
      yearsExperience: 7,
      availability: "LIMITED",
      location: { city: "Pune", country: "India" },
      category: { slug: "web-development" },
      education: [{ school: "University of Pune", degree: "BSc Statistics", from: 2010, to: 2013 }],
      certifications: [{ name: "Cloud data engineer", issuer: null, year: 2021 }],
      links: { website: "https://ananya.example", github: "https://github.com/ananya-example", linkedin: null, portfolio: null },
    });
    expect(profile?.profile.skills.map((skill) => skill.slug)).toEqual(["react", "node-js"]);

    expect(profile?.portfolio.map((item) => item.title)).toEqual(["Inventory dashboard", "Older project"]);
    expect(profile?.portfolio[0]).toMatchObject({
      id: showcase._id.toHexString(),
      images: [{ url: "/api/files/public/portfolio/dashboard.png", name: "dashboard.png", mimeType: "image/png" }],
      link: "https://example.com/case-study",
      category: { slug: "web-development" },
      skills: [{ slug: "react" }],
    });
    expect(profile?.portfolio[1]?.link).toBeNull();

    expect(profile?.reviews.total).toBe(2);
    const shown = profile?.reviews.items.find((item) => item.id === review._id.toHexString());
    expect(shown).toMatchObject({
      rating: 4,
      comment: "Clear updates every week.",
      isDemo: false,
      reviewer: { id: contract.client.toHexString() },
      contract: { id: contract._id.toHexString(), title: "Sales dashboard build" },
    });
    expect(profile?.reviews.items.filter((item) => item.isDemo)).toHaveLength(1);

    expect(profile?.stats).toEqual({
      ratingAvg: 4.5,
      ratingCount: 2,
      jobsCompleted: 3,
      memberSince: freelancer.createdAt.toISOString(),
      lastActive: "THIS_WEEK",
    });
    expect(profile?.isDemo).toBe(false);
    expect(profile?.isOwner).toBe(false);
    expect(profile?.restriction).toBeNull();
  });

  it("finds usernames case-insensitively and tells the freelancer it is their own profile", async () => {
    const freelancer = await freelancerWithProfile();
    const own = await getPublicFreelancerProfile(username(freelancer).toUpperCase(), viewerOf(freelancer));
    expect(own?.isOwner).toBe(true);
    expect(own?.user.id).toBe(freelancer._id.toHexString());
  });

  it("returns null for unknown, malformed and non-freelancer usernames", async () => {
    const viewer = viewerOf(await createFreelancerUser());
    const client = await createClientUser();
    const withoutProfile = await createFreelancerUser();

    expect(await getPublicFreelancerProfile("nobody-by-this-name", viewer)).toBeNull();
    expect(await getPublicFreelancerProfile("../admin", viewer)).toBeNull();
    expect(await getPublicFreelancerProfile("", viewer)).toBeNull();
    expect(await getPublicFreelancerProfile(username(client), viewer)).toBeNull();
    expect(await getPublicFreelancerProfile(username(withoutProfile), viewer)).toBeNull();
  });

  it("hides private profiles and inactive accounts from other members, not from the freelancer or admins", async () => {
    const privateProfile = await freelancerWithProfile({ visibility: "PRIVATE" });
    const suspended = await freelancerWithProfile({}, { status: "SUSPENDED" });
    const deleted = await freelancerWithProfile({}, { deletedAt: new Date() });
    const member = viewerOf(await createFreelancerUser());
    const client = viewerOf(await createClientUser());
    const admin = viewerOf(await createAdminUser());

    for (const [account, restriction] of [
      [privateProfile, "PRIVATE"],
      [suspended, "INACTIVE"],
      [deleted, "INACTIVE"],
    ] as const) {
      expect(await getPublicFreelancerProfile(username(account), member)).toBeNull();
      expect(await getPublicFreelancerProfile(username(account), client)).toBeNull();
      expect(await getPublicFreelancerProfile(username(account), null)).toBeNull();
      expect(await getPublicFreelancerSummary(username(account), member)).toBeNull();
      expect((await getPublicFreelancerProfile(username(account), admin))?.restriction).toBe(restriction);
    }
    const own = await getPublicFreelancerProfile(username(privateProfile), viewerOf(privateProfile));
    expect(own).toMatchObject({ isOwner: true, restriction: "PRIVATE" });
  });

  it("shows sample profiles while demo mode is on and hides them when it is off", async () => {
    const sample = await freelancerWithProfile({ isDemo: true });
    const member = viewerOf(await createFreelancerUser());

    expect(await getPublicFreelancerProfile(username(sample), member)).toMatchObject({ isDemo: true, restriction: null });
    await setDemoMode(false);
    expect(await getPublicFreelancerProfile(username(sample), member)).toBeNull();
    expect((await getPublicFreelancerProfile(username(sample), viewerOf(await createAdminUser())))?.restriction).toBe("DEMO_HIDDEN");
  });

  it("gives a sample profile no last-active time, which the seed invented (§17)", async () => {
    const sample = await freelancerWithProfile({ isDemo: true }, { lastActiveAt: daysAgo(1) });
    const genuine = await freelancerWithProfile({}, { lastActiveAt: daysAgo(1) });
    const member = viewerOf(await createFreelancerUser());

    expect((await getPublicFreelancerProfile(username(sample), member))?.stats.lastActive).toBeNull();
    expect((await getPublicFreelancerProfile(username(genuine), member))?.stats.lastActive).toBe("THIS_WEEK");
  });

  it("pages reviews newest first", async () => {
    const freelancer = await freelancerWithProfile();
    const reviewer = await createClientUser();
    for (let n = 1; n <= PROFILE_REVIEWS_PAGE_SIZE + 2; n += 1) {
      await ReviewModel.create({
        contract: new Types.ObjectId(),
        reviewer: reviewer._id,
        reviewee: freelancer._id,
        direction: "CLIENT_TO_FREELANCER",
        rating: 4,
        comment: `Review number ${n}`,
        createdAt: daysAgo(n),
      });
    }

    const first = await getPublicFreelancerProfile(username(freelancer), null);
    expect(first?.reviews).toMatchObject({ page: 1, total: 12, totalPages: 2 });
    expect(first?.reviews.items).toHaveLength(PROFILE_REVIEWS_PAGE_SIZE);
    expect(first?.reviews.items[0]?.comment).toBe("Review number 1");

    const second = await getPublicFreelancerProfile(username(freelancer), null, { reviewsPage: 2 });
    expect(second?.reviews.items.map((item) => item.comment)).toEqual(["Review number 11", "Review number 12"]);
    // Reviews whose contract no longer exists still show, without a contract title.
    expect(second?.reviews.items[0]?.contract).toBeNull();
  });
});

describe("getPublicFreelancerSummary", () => {
  it("returns the name and headline for page metadata", async () => {
    const freelancer = await freelancerWithProfile({ headline: "Copywriter for D2C brands" }, { fullName: "Kabir Das" });
    expect(await getPublicFreelancerSummary(username(freelancer), null)).toEqual({
      fullName: "Kabir Das",
      headline: "Copywriter for D2C brands",
    });
  });
});
