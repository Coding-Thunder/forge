import { Types } from "mongoose";
import { describe, expect, it } from "vitest";
import {
  updateAvatarAction,
  updateCompanyLogoAction,
  updateCompanyProfileAction,
  updateFreelancerProfileAction,
  updateHiringPreferencesAction,
} from "@/server/actions/profile";
import { createPortfolioProjectAction } from "@/server/actions/portfolio";
import { getViewer } from "@/server/auth/viewer";
import { toObjectId } from "@/server/db/dto";
import { DemoRestrictedError } from "@/server/errors";
import { ClientProfileModel } from "@/server/models/client-profile";
import { FileModel } from "@/server/models/file";
import { FreelancerProfileModel } from "@/server/models/freelancer-profile";
import { SkillModel } from "@/server/models/skill";
import { UserModel } from "@/server/models/user";
import { getProfileChecklist } from "@/server/services/profile/completion";
import { updateCompanyProfile } from "@/server/services/profile/client";
import { updateFreelancerProfileSection } from "@/server/services/profile/freelancer";
import { updateAvatar } from "@/server/services/profile/pictures";
import { setupTestDatabase } from "../../helpers/db";
import { catchError } from "../../helpers/errors";
import { createActor, createCategory } from "../../factories";
import { LONG_BIO, signedIn, taxonomy, uploadPicture } from "./helpers";

setupTestDatabase();

async function freelancerProfile(userId: string) {
  return FreelancerProfileModel.findOne({ user: toObjectId(userId) }).orFail().lean();
}

async function clientProfile(userId: string) {
  return ClientProfileModel.findOne({ user: toObjectId(userId) }).orFail().lean();
}

async function completionOf(userId: string): Promise<number> {
  return (await UserModel.findById(userId).orFail().lean()).profileCompletion;
}

describe("freelancer profile editor", () => {
  it("saves every section without a membership and recomputes the completion", async () => {
    const user = await signedIn({ role: "FREELANCER", membership: "none" });
    expect((await getViewer())?.membership.hasAccess).toBe(false);
    const { categoryId, skillIds } = await taxonomy();

    expect(
      await updateFreelancerProfileAction({
        section: "about",
        headline: "Full-stack developer for product teams",
        bio: LONG_BIO,
        country: "India",
        city: "Kochi",
      }),
    ).toEqual({ ok: true, data: { section: "about", profileCompletion: 35 }, message: "Profile saved" });

    expect(
      await updateFreelancerProfileAction({
        section: "skills",
        primaryCategoryId: categoryId,
        skillIds,
        hourlyRate: "1,250",
        availability: "LIMITED",
      }),
    ).toMatchObject({ ok: true, data: { profileCompletion: 60 } });
    expect(await updateFreelancerProfileAction({ section: "experience", experienceLevel: "INTERMEDIATE", yearsExperience: "4" })).toMatchObject({
      ok: true,
    });
    expect(
      await updateFreelancerProfileAction({
        section: "languages",
        languages: [
          { name: "English", proficiency: "FLUENT" },
          { name: "Malayalam", proficiency: "NATIVE" },
        ],
      }),
    ).toMatchObject({ ok: true, data: { profileCompletion: 65 } });
    expect(
      await updateFreelancerProfileAction({
        section: "education",
        education: [{ school: "College of Engineering, Trivandrum", degree: "B.Tech", from: "2012", to: "2016" }],
      }),
    ).toMatchObject({ ok: true, data: { profileCompletion: 75 } });
    expect(
      await updateFreelancerProfileAction({
        section: "certifications",
        certifications: [{ name: "AWS Certified Developer", issuer: "Amazon Web Services", year: "2023" }],
      }),
    ).toMatchObject({ ok: true, data: { profileCompletion: 75 } });
    expect(
      await updateFreelancerProfileAction({
        section: "links",
        links: { website: "https://meera.example.com", github: "https://github.com/meera", linkedin: "", portfolio: "" },
      }),
    ).toMatchObject({ ok: true });
    expect(await updateFreelancerProfileAction({ section: "visibility", visibility: "PRIVATE" })).toMatchObject({ ok: true });

    const profile = await freelancerProfile(user.userId);
    expect(profile).toMatchObject({
      headline: "Full-stack developer for product teams",
      bio: LONG_BIO,
      location: { country: "India", city: "Kochi" },
      hourlyRate: 125_000,
      availability: "LIMITED",
      experienceLevel: "INTERMEDIATE",
      yearsExperience: 4,
      education: [{ school: "College of Engineering, Trivandrum", degree: "B.Tech", from: 2012, to: 2016 }],
      certifications: [{ name: "AWS Certified Developer", issuer: "Amazon Web Services", year: 2023 }],
      links: { website: "https://meera.example.com", github: "https://github.com/meera", linkedin: null, portfolio: null },
      visibility: "PRIVATE",
    });
    expect(profile.primaryCategory?.toHexString()).toBe(categoryId);
    expect(profile.skills.map((id) => id.toHexString())).toEqual(skillIds);
    expect(profile.languages.map((language) => language.name)).toEqual(["English", "Malayalam"]);

    // The avatar and a portfolio project complete the checklist.
    const avatar = await uploadPicture("AVATAR");
    expect(await updateAvatarAction({ fileId: avatar.file })).toEqual({
      ok: true,
      data: { avatarUrl: avatar.url, profileCompletion: 85 },
      message: "Profile photo updated",
    });
    expect(await createPortfolioProjectAction({ title: "Clinic booking app", description: "", skillIds: [], imageFileIds: [] })).toMatchObject({
      ok: true,
    });
    expect(await completionOf(user.userId)).toBe(100);
    const checklist = await getProfileChecklist(user.userId);
    expect(checklist.percent).toBe(100);
    expect(checklist.items.every((item) => item.done)).toBe(true);
  });

  it("rejects invalid input field by field", async () => {
    await signedIn({ role: "FREELANCER" });
    const { categoryId, skillIds } = await taxonomy(2);

    expect(await updateFreelancerProfileAction({ section: "about", headline: "Dev", bio: "Short bio.", country: "Atlantis", city: "" })).toMatchObject({
      ok: false,
      error: {
        code: "VALIDATION",
        fieldErrors: { headline: expect.any(Array), bio: expect.any(Array), country: expect.any(Array) },
      },
    });

    const skills = { section: "skills" as const, primaryCategoryId: categoryId, skillIds, hourlyRate: "1500", availability: "AVAILABLE" as const };
    expect(await updateFreelancerProfileAction({ ...skills, hourlyRate: "50" })).toMatchObject({
      ok: false,
      error: { fieldErrors: { hourlyRate: expect.any(Array) } },
    });
    expect(await updateFreelancerProfileAction({ ...skills, skillIds: [] })).toMatchObject({
      ok: false,
      error: { fieldErrors: { skillIds: expect.any(Array) } },
    });
    expect(await updateFreelancerProfileAction({ ...skills, primaryCategoryId: "" })).toMatchObject({
      ok: false,
      error: { fieldErrors: { primaryCategoryId: ["Choose your main category."] } },
    });
    expect(await updateFreelancerProfileAction({ ...skills, primaryCategoryId: new Types.ObjectId().toHexString() })).toMatchObject({
      ok: false,
      error: { fieldErrors: { primaryCategoryId: ["Choose a category from the list."] } },
    });
    await SkillModel.updateOne({ _id: toObjectId(skillIds[0]) }, { $set: { isActive: false } });
    expect(await updateFreelancerProfileAction(skills)).toMatchObject({
      ok: false,
      error: { fieldErrors: { skillIds: ["One of the skills is no longer available. Choose again."] } },
    });

    expect(
      await updateFreelancerProfileAction({
        section: "languages",
        languages: [
          { name: "Hindi", proficiency: "NATIVE" },
          { name: "hindi", proficiency: "FLUENT" },
        ],
      }),
    ).toMatchObject({ ok: false, error: { code: "VALIDATION" } });
    expect(await updateFreelancerProfileAction({ section: "languages", languages: [] })).toMatchObject({
      ok: false,
      error: { code: "VALIDATION" },
    });
    expect(
      await updateFreelancerProfileAction({ section: "education", education: [{ school: "IIT Bombay", degree: "", from: "2020", to: "2016" }] }),
    ).toMatchObject({ ok: false, error: { fieldErrors: { "education.0.to": ["The end year must be after the start year."] } } });
    expect(
      await updateFreelancerProfileAction({
        section: "links",
        links: { website: "javascript:alert(1)", github: "", linkedin: "", portfolio: "" },
      }),
    ).toMatchObject({ ok: false, error: { code: "VALIDATION" } });
  });

  it("keeps a category or skill that was retired after it was saved", async () => {
    const user = await signedIn({ role: "FREELANCER" });
    const { categoryId, skillIds } = await taxonomy(2);
    const skills = { section: "skills" as const, primaryCategoryId: categoryId, skillIds, hourlyRate: "1500", availability: "AVAILABLE" as const };
    expect(await updateFreelancerProfileAction(skills)).toMatchObject({ ok: true });
    await SkillModel.updateMany({ _id: { $in: skillIds.map(toObjectId) } }, { $set: { isActive: false } });
    expect(await updateFreelancerProfileAction({ ...skills, hourlyRate: "1800" })).toMatchObject({ ok: true });
    expect((await freelancerProfile(user.userId)).hourlyRate).toBe(180_000);
  });

  it("is only for freelancers", async () => {
    await signedIn({ role: "CLIENT" });
    expect(await updateFreelancerProfileAction({ section: "visibility", visibility: "PRIVATE" })).toMatchObject({
      ok: false,
      error: { code: "FORBIDDEN" },
    });
  });
});

describe("profile pictures", () => {
  it("uses only the owner's own uploads for the right purpose", async () => {
    const other = await signedIn({ role: "FREELANCER" });
    const othersAvatar = await uploadPicture("AVATAR");

    const user = await signedIn({ role: "FREELANCER", membership: "none" });
    expect(await updateAvatarAction({ fileId: othersAvatar.file })).toMatchObject({
      ok: false,
      error: { code: "VALIDATION", fieldErrors: { fileId: ["One of the files could not be found. Upload it again."] } },
    });
    const portfolioImage = await uploadPicture("PORTFOLIO_IMAGE");
    expect(await updateAvatarAction({ fileId: portfolioImage.file })).toMatchObject({
      ok: false,
      error: { code: "VALIDATION", fieldErrors: { fileId: expect.any(Array) } },
    });
    expect((await UserModel.findById(user.userId).orFail().lean()).avatar).toBeNull();

    const avatar = await uploadPicture("AVATAR");
    expect(await updateAvatarAction({ fileId: avatar.file })).toMatchObject({ ok: true, data: { avatarUrl: avatar.url } });
    expect((await UserModel.findById(user.userId).orFail().lean()).avatar).toBe(avatar.url);
    const file = await FileModel.findById(avatar.file).orFail().lean();
    expect(file.contexts).toEqual([expect.objectContaining({ type: "PROFILE", id: toObjectId(user.userId) })]);
    // The other account's file was never attached.
    expect((await FileModel.findById(othersAvatar.file).orFail().lean()).contexts).toEqual([]);
    expect((await UserModel.findById(other.userId).orFail().lean()).avatar).toBeNull();

    expect(await updateAvatarAction({ fileId: null })).toEqual({
      ok: true,
      data: { avatarUrl: null, profileCompletion: expect.any(Number) },
      message: "Profile photo removed",
    });
    expect((await UserModel.findById(user.userId).orFail().lean()).avatar).toBeNull();
  });

  it("refuses a company logo from freelancers", async () => {
    await signedIn({ role: "FREELANCER" });
    const logo = await uploadPicture("COMPANY_LOGO");
    expect(await updateCompanyLogoAction({ fileId: logo.file })).toMatchObject({ ok: false, error: { code: "FORBIDDEN" } });
  });
});

describe("client company profile", () => {
  it("saves the company, logo and hiring preferences without a membership", async () => {
    const user = await signedIn({ role: "CLIENT", membership: "none" });
    const category = await createCategory();
    expect(
      await updateCompanyProfileAction({
        isIndividual: false,
        companyName: "Saffron Labs",
        companySize: "11_50",
        industry: "Agritech",
        website: "https://saffron.example.com",
        description: "We build software for spice exporters in Kerala.",
        country: "India",
        city: "Kochi",
      }),
    ).toMatchObject({ ok: true, data: { profileCompletion: 70 } });
    expect(await clientProfile(user.userId)).toMatchObject({
      companyName: "Saffron Labs",
      companySize: "11_50",
      industry: "Agritech",
      website: "https://saffron.example.com",
      location: { country: "India", city: "Kochi" },
    });

    const logo = await uploadPicture("COMPANY_LOGO", "logo.png");
    expect(await updateCompanyLogoAction({ fileId: logo.file })).toEqual({
      ok: true,
      data: { logoUrl: logo.url, profileCompletion: 85 },
      message: "Logo updated",
    });
    expect((await clientProfile(user.userId)).logo).toBe(logo.url);

    expect(
      await updateHiringPreferencesAction({
        categoryIds: [category._id.toHexString()],
        budgetMin: "10000",
        budgetMax: "50000",
        preferredExperience: "ANY",
      }),
    ).toMatchObject({ ok: true, data: { profileCompletion: 100 } });
    expect((await clientProfile(user.userId)).hiringPreferences).toMatchObject({
      typicalBudget: { minMinor: 1_000_000, maxMinor: 5_000_000 },
      preferredExperience: null,
    });

    // Hiring as an individual stores "Individual" and "Just me".
    expect(
      await updateCompanyProfileAction({
        isIndividual: true,
        companyName: "",
        companySize: "51_200",
        industry: "",
        website: "",
        description: "",
        country: "India",
        city: "",
      }),
    ).toMatchObject({ ok: true });
    expect(await clientProfile(user.userId)).toMatchObject({ companyName: "Individual", companySize: "SOLO", industry: null, website: null });
  });

  it("validates the company and the budget range", async () => {
    await signedIn({ role: "CLIENT" });
    expect(
      await updateCompanyProfileAction({
        isIndividual: false,
        companyName: "",
        companySize: "2_10",
        industry: "",
        website: "not a url",
        description: "",
        country: "India",
        city: "",
      }),
    ).toMatchObject({ ok: false, error: { code: "VALIDATION", fieldErrors: { companyName: expect.any(Array), website: expect.any(Array) } } });
    expect(await updateHiringPreferencesAction({ categoryIds: [], budgetMin: "60000", budgetMax: "5000", preferredExperience: "ANY" })).toMatchObject({
      ok: false,
      error: { code: "VALIDATION" },
    });
    expect(await updateHiringPreferencesAction({ categoryIds: [], budgetMin: "5000", budgetMax: "", preferredExperience: "ANY" })).toMatchObject({
      ok: false,
      error: { code: "VALIDATION" },
    });
    expect(
      await updateHiringPreferencesAction({
        categoryIds: [new Types.ObjectId().toHexString()],
        budgetMin: "",
        budgetMax: "",
        preferredExperience: "EXPERT",
      }),
    ).toMatchObject({ ok: false, error: { fieldErrors: { categoryIds: expect.any(Array) } } });
  });

  it("is only for clients", async () => {
    await signedIn({ role: "FREELANCER" });
    expect(await updateHiringPreferencesAction({ categoryIds: [], budgetMin: "", budgetMax: "", preferredExperience: "ANY" })).toMatchObject({
      ok: false,
      error: { code: "FORBIDDEN" },
    });
  });
});

describe("sample accounts", () => {
  it("cannot change their profile", async () => {
    const { actor: freelancer } = await createActor({ role: "FREELANCER", isDemo: true });
    expect(await catchError(updateFreelancerProfileSection(freelancer, { section: "visibility", visibility: "PRIVATE" }))).toBeInstanceOf(
      DemoRestrictedError,
    );
    expect(await catchError(updateAvatar(freelancer, null))).toBeInstanceOf(DemoRestrictedError);

    const { actor: client } = await createActor({ role: "CLIENT", isDemo: true });
    const error = await catchError(
      updateCompanyProfile(client, {
        isIndividual: true,
        companyName: "Individual",
        companySize: "SOLO",
        industry: null,
        website: null,
        description: null,
        country: "India",
        city: null,
      }),
    );
    expect(error).toBeInstanceOf(DemoRestrictedError);
  });
});
