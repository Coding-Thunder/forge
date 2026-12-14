import { describe, expect, it } from "vitest";
import { checkUsernameAction } from "@/server/actions/account";
import {
  chooseRoleAction,
  completeOnboardingAction,
  completePortfolioStepAction,
  confirmMembershipStepAction,
  confirmReviewAction,
  saveBasicInfoAction,
  saveCompanyDetailsAction,
  saveFreelancerDetailsAction,
  saveHiringPreferencesStepAction,
  savePictureAction,
  skipStepAction,
} from "@/server/actions/onboarding";
import { createPortfolioProjectAction } from "@/server/actions/portfolio";
import { getViewer, type Actor } from "@/server/auth/viewer";
import { toObjectId } from "@/server/db/dto";
import { EmailNotVerifiedError } from "@/server/errors";
import { AuditLogModel } from "@/server/models/audit-log";
import { ClientProfileModel } from "@/server/models/client-profile";
import { FileModel } from "@/server/models/file";
import { FreelancerProfileModel } from "@/server/models/freelancer-profile";
import { NotificationModel } from "@/server/models/notification";
import { PortfolioProjectModel } from "@/server/models/portfolio-project";
import { UserModel } from "@/server/models/user";
import { createMembershipOrder } from "@/server/services/billing/membership";
import { getOnboardingState } from "@/server/services/onboarding/state";
import { storeUpload, type UploadPurpose } from "@/server/storage";
import { setupTestDatabase } from "../../helpers/db";
import { catchError } from "../../helpers/errors";
import { createCategory, createSkill, createUser } from "../../factories";
import { fileOf, PNG_BYTES } from "../../unit/auth/file-fixtures";
import { createPasswordUser, emailsTo, grantMembership, signIn } from "../auth/helpers";

setupTestDatabase();

type PasswordUserOptions = Parameters<typeof createPasswordUser>[0];

/** A new account that signed up and has not chosen a role (onboarding step 2), signed in. */
async function newcomer(options: PasswordUserOptions = {}) {
  const user = await createPasswordUser({ role: null, ...options });
  await signIn(user.email);
  return user;
}

async function storedUser(userId: string) {
  return UserModel.findById(userId).orFail().lean();
}

async function savedStep(userId: string): Promise<number | undefined> {
  return (await storedUser(userId)).onboarding?.step;
}

async function signedInActor(): Promise<Actor> {
  const viewer = await getViewer();
  if (!viewer) throw new Error("not signed in");
  return { ...viewer, supportView: null };
}

async function upload(purpose: UploadPurpose, name = "picture.png") {
  return storeUpload(await signedInActor(), purpose, fileOf(PNG_BYTES, name, "image/png"));
}

async function taxonomy() {
  const category = await createCategory({ name: "Web development" });
  const skills = await Promise.all([1, 2, 3, 4, 5].map(() => createSkill({ category: category._id })));
  return { categoryId: category._id.toHexString(), skillIds: skills.map((skill) => skill._id.toHexString()) };
}

const BASIC_INFO = {
  fullName: "Meera Iyer",
  username: "meera-builds",
  country: "India",
  city: "Pune",
  languages: [{ name: "English", proficiency: "FLUENT" as const }],
};

function freelancerDetails(categoryId: string, skillIds: string[]) {
  return {
    headline: "Full-stack developer for small product teams",
    bio: "I build web products end to end with React, Next.js and Node.js. ".repeat(4),
    primaryCategoryId: categoryId,
    skillIds,
    experienceLevel: "EXPERT" as const,
    yearsExperience: "7",
    hourlyRate: "1500",
    availability: "AVAILABLE" as const,
  };
}

const COMPANY = {
  isIndividual: false,
  companyName: "Saffron Labs",
  companySize: "2_10" as const,
  industry: "Software",
  website: "https://saffron.example.com",
  description: "We build tools for spice exporters.",
};

describe("step 2: account type", () => {
  it("starts on step 2, sets the role once and creates the empty profile", async () => {
    const user = await newcomer();
    expect(await savedStep(user.userId)).toBe(2);

    const chosen = await chooseRoleAction({ role: "FREELANCER" });
    expect(chosen).toEqual({ ok: true, data: { savedStep: 3, redirectTo: "/onboarding?step=3" } });
    expect(await storedUser(user.userId)).toMatchObject({ role: "FREELANCER", onboarding: { step: 3 } });
    expect(await FreelancerProfileModel.countDocuments({ user: toObjectId(user.userId) })).toBe(1);
    expect(await AuditLogModel.countDocuments({ action: "onboarding.role_selected", targetId: user.userId })).toBe(1);

    // The same role again changes nothing; another role is refused.
    expect(await chooseRoleAction({ role: "FREELANCER" })).toMatchObject({ ok: true });
    expect(await chooseRoleAction({ role: "CLIENT" })).toMatchObject({ ok: false, error: { code: "CONFLICT" } });
    expect((await storedUser(user.userId)).role).toBe("FREELANCER");
    expect(await ClientProfileModel.countDocuments({ user: toObjectId(user.userId) })).toBe(0);
    expect(await FreelancerProfileModel.countDocuments({ user: toObjectId(user.userId) })).toBe(1);
    expect(await AuditLogModel.countDocuments({ action: "onboarding.role_selected", targetId: user.userId })).toBe(1);
  });

  it("never sets an admin role", async () => {
    const user = await newcomer();
    for (const role of ["ADMIN", "SUPER_ADMIN"]) {
      const input = { role } as unknown as Parameters<typeof chooseRoleAction>[0];
      expect(await chooseRoleAction(input)).toMatchObject({ ok: false, error: { code: "VALIDATION", fieldErrors: { role: expect.any(Array) } } });
    }
    expect((await storedUser(user.userId)).role).toBeNull();

    const admin = await createPasswordUser({ role: "ADMIN" });
    await signIn(admin.email);
    expect(await chooseRoleAction({ role: "FREELANCER" })).toMatchObject({ ok: false, error: { code: "FORBIDDEN" } });
    expect((await storedUser(admin.userId)).role).toBe("ADMIN");
  });

  it("preselects nothing on the server: only the action sets the role", async () => {
    const user = await newcomer();
    const viewer = await getViewer();
    expect(viewer && getOnboardingState(viewer, "5")).toMatchObject({ role: null, saved: 2, current: 2 });
    expect((await storedUser(user.userId)).role).toBeNull();
  });
});

describe("step order", () => {
  it("cannot skip ahead", async () => {
    const { categoryId, skillIds } = await taxonomy();
    const user = await newcomer();
    // No role yet: the role-specific steps are closed.
    expect(await saveBasicInfoAction(BASIC_INFO)).toMatchObject({ ok: false, error: { code: "FORBIDDEN" } });

    await chooseRoleAction({ role: "FREELANCER" });
    expect(await saveFreelancerDetailsAction(freelancerDetails(categoryId, skillIds))).toMatchObject({
      ok: false,
      error: { code: "CONFLICT", message: "Finish the earlier steps first." },
    });
    expect(await savePictureAction({})).toMatchObject({ ok: false, error: { code: "CONFLICT" } });
    expect(await skipStepAction({ step: 7 })).toMatchObject({ ok: false, error: { code: "CONFLICT" } });
    expect(await confirmReviewAction({})).toMatchObject({ ok: false, error: { code: "CONFLICT" } });
    expect(await confirmMembershipStepAction({})).toMatchObject({ ok: false, error: { code: "CONFLICT" } });
    expect(await completeOnboardingAction({})).toMatchObject({ ok: false, error: { code: "CONFLICT" } });
    expect(await savedStep(user.userId)).toBe(3);
    expect(await FreelancerProfileModel.findOne({ user: toObjectId(user.userId) }).orFail().lean()).toMatchObject({ headline: "" });
  });

  it("skips the client step for freelancers and the freelancer step for clients", async () => {
    const { categoryId, skillIds } = await taxonomy();
    const freelancer = await newcomer();
    await chooseRoleAction({ role: "FREELANCER" });
    expect(await saveBasicInfoAction(BASIC_INFO)).toMatchObject({ ok: true, data: { savedStep: 4, redirectTo: "/onboarding?step=4" } });
    expect(await saveCompanyDetailsAction(COMPANY)).toMatchObject({ ok: false, error: { code: "FORBIDDEN" } });
    expect(await saveFreelancerDetailsAction(freelancerDetails(categoryId, skillIds))).toMatchObject({
      ok: true,
      data: { savedStep: 6, redirectTo: "/onboarding?step=6" },
    });
    expect(await savedStep(freelancer.userId)).toBe(6);

    const client = await newcomer();
    await chooseRoleAction({ role: "CLIENT" });
    expect(await saveBasicInfoAction({ ...BASIC_INFO, username: "saffron-hiring", languages: [] })).toMatchObject({
      ok: true,
      data: { savedStep: 5, redirectTo: "/onboarding?step=5" },
    });
    expect(await saveFreelancerDetailsAction(freelancerDetails(categoryId, skillIds))).toMatchObject({ ok: false, error: { code: "FORBIDDEN" } });
    expect(await saveCompanyDetailsAction(COMPANY)).toMatchObject({ ok: true, data: { savedStep: 6 } });
    expect(await savedStep(client.userId)).toBe(6);
  });

  it("lets people go back to a saved step without moving the saved step back", async () => {
    const user = await newcomer();
    await chooseRoleAction({ role: "CLIENT" });
    await saveBasicInfoAction({ ...BASIC_INFO, languages: [] });
    await saveCompanyDetailsAction(COMPANY);
    expect(await savedStep(user.userId)).toBe(6);
    expect(await saveBasicInfoAction({ ...BASIC_INFO, fullName: "Meera Iyer Rao", languages: [] })).toMatchObject({
      ok: true,
      data: { savedStep: 6, redirectTo: "/onboarding?step=5" },
    });
    expect(await storedUser(user.userId)).toMatchObject({ fullName: "Meera Iyer Rao", onboarding: { step: 6 } });
  });
});

describe("each step persists and the wizard resumes", () => {
  it("takes a freelancer through every step without a membership until step 9", async () => {
    const { categoryId, skillIds } = await taxonomy();
    const user = await newcomer({ fullName: "Meera I" });
    await chooseRoleAction({ role: "FREELANCER" });

    expect(await saveBasicInfoAction(BASIC_INFO)).toMatchObject({ ok: true });
    expect(await storedUser(user.userId)).toMatchObject({ fullName: "Meera Iyer", username: "meera-builds" });
    expect(await FreelancerProfileModel.findOne({ user: toObjectId(user.userId) }).orFail().lean()).toMatchObject({
      location: { country: "India", city: "Pune" },
      languages: [{ name: "English", proficiency: "FLUENT" }],
    });

    expect(await saveFreelancerDetailsAction(freelancerDetails(categoryId, skillIds))).toMatchObject({ ok: true });
    const profile = await FreelancerProfileModel.findOne({ user: toObjectId(user.userId) }).orFail().lean();
    expect(profile).toMatchObject({ experienceLevel: "EXPERT", yearsExperience: 7, hourlyRate: 150_000, availability: "AVAILABLE" });
    expect(profile.primaryCategory?.toHexString()).toBe(categoryId);
    expect(profile.skills.map((id) => id.toHexString())).toEqual(skillIds);

    // Resume: a fresh visit opens the saved step, whatever ?step asks for.
    const viewer = await getViewer();
    expect(viewer && getOnboardingState(viewer, undefined)).toMatchObject({ saved: 6, current: 6 });
    expect(viewer && getOnboardingState(viewer, "9")).toMatchObject({ saved: 6, current: 6 });
    expect(viewer && getOnboardingState(viewer, "3")).toMatchObject({ saved: 6, current: 3, previousStep: 2 });

    const avatar = await upload("AVATAR");
    expect(await savePictureAction({ avatarFileId: avatar.file })).toMatchObject({ ok: true, data: { savedStep: 7 } });
    expect((await storedUser(user.userId)).avatar).toBe(avatar.url);
    const file = await FileModel.findById(avatar.file).orFail().lean();
    expect(file.contexts.map((context) => context.type)).toContain("PROFILE");

    // Portfolio projects can be added during onboarding, without a membership.
    const image = await upload("PORTFOLIO_IMAGE", "dashboard.png");
    const project = await createPortfolioProjectAction({
      title: "Inventory dashboard",
      description: "Stock, orders and shipments per warehouse.",
      categoryId,
      skillIds: skillIds.slice(0, 2),
      imageFileIds: [image.file],
      link: "https://example.com/case-study",
      completedAt: "2026-03-31",
    });
    expect(project).toMatchObject({ ok: true, data: { total: 1 } });
    expect(await PortfolioProjectModel.countDocuments({ freelancer: toObjectId(user.userId), deletedAt: null })).toBe(1);
    expect(await completePortfolioStepAction({})).toMatchObject({ ok: true, data: { savedStep: 8 } });
    expect(await confirmReviewAction({})).toMatchObject({ ok: true, data: { savedStep: 9, redirectTo: "/onboarding?step=9" } });

    // Step 9 completes only with membership access; step 10 only after step 9.
    expect(await completeOnboardingAction({})).toMatchObject({ ok: false, error: { code: "CONFLICT" } });
    expect(await confirmMembershipStepAction({})).toMatchObject({ ok: false, error: { code: "MEMBERSHIP_REQUIRED" } });
    expect(await savedStep(user.userId)).toBe(9);

    await grantMembership(user.userId);
    expect(await confirmMembershipStepAction({})).toMatchObject({ ok: true, data: { savedStep: 10, redirectTo: "/onboarding?step=10" } });
    const member = await getViewer();
    expect(member && getOnboardingState(member, "10")).toMatchObject({ saved: 10, current: 10 });

    expect(await completeOnboardingAction({ destination: "FIND_WORK" })).toEqual({ ok: true, data: { redirectTo: "/dashboard/jobs" } });
    const finished = await storedUser(user.userId);
    expect(finished.onboarding?.completedAt).toBeInstanceOf(Date);
    expect(finished.profileCompletion).toBe(90);
    expect(await NotificationModel.countDocuments({ user: toObjectId(user.userId), type: "SYSTEM" })).toBe(1);
    expect(await AuditLogModel.countDocuments({ action: "onboarding.completed", targetId: user.userId })).toBe(1);
    const welcome = (await emailsTo(user.email)).filter((email) => email.subject === "Your FORGE account is ready");
    expect(welcome).toHaveLength(1);
    expect(welcome[0]?.category).toBe("ACCOUNT");

    // Finishing again only answers the destination: no second email or notification.
    expect(await completeOnboardingAction({ destination: "DASHBOARD" })).toEqual({ ok: true, data: { redirectTo: "/dashboard" } });
    expect((await emailsTo(user.email)).filter((email) => email.subject === "Your FORGE account is ready")).toHaveLength(1);
    expect(await NotificationModel.countDocuments({ user: toObjectId(user.userId), type: "SYSTEM" })).toBe(1);
    // The other steps are closed once onboarding is complete.
    expect(await confirmReviewAction({})).toMatchObject({ ok: false });
  });

  it("saves a client's company, logo and hiring preferences", async () => {
    const category = await createCategory();
    const user = await newcomer();
    await chooseRoleAction({ role: "CLIENT" });
    await saveBasicInfoAction({ ...BASIC_INFO, username: "saffron-hires", languages: [] });
    expect(await saveCompanyDetailsAction({ ...COMPANY, isIndividual: true, companyName: "" })).toMatchObject({ ok: true });
    expect(await ClientProfileModel.findOne({ user: toObjectId(user.userId) }).orFail().lean()).toMatchObject({
      companyName: "Individual",
      companySize: "SOLO",
      industry: "Software",
      location: { country: "India", city: "Pune" },
    });

    const logo = await upload("COMPANY_LOGO", "logo.png");
    const avatar = await upload("AVATAR", "me.png");
    expect(await savePictureAction({ logoFileId: logo.file, avatarFileId: avatar.file })).toMatchObject({ ok: true, data: { savedStep: 7 } });
    expect((await ClientProfileModel.findOne({ user: toObjectId(user.userId) }).orFail().lean()).logo).toBe(logo.url);
    expect((await storedUser(user.userId)).avatar).toBe(avatar.url);

    expect(
      await saveHiringPreferencesStepAction({
        categoryIds: [category._id.toHexString()],
        budgetMin: "5000",
        budgetMax: "20,000",
        preferredExperience: "INTERMEDIATE",
      }),
    ).toMatchObject({ ok: true, data: { savedStep: 8 } });
    const preferences = (await ClientProfileModel.findOne({ user: toObjectId(user.userId) }).orFail().lean()).hiringPreferences;
    expect(preferences.typicalBudget).toEqual({ minMinor: 500_000, maxMinor: 2_000_000 });
    expect(preferences.preferredExperience).toBe("INTERMEDIATE");
    expect(preferences.categories.map((id) => id.toHexString())).toEqual([category._id.toHexString()]);
    expect(await completePortfolioStepAction({})).toMatchObject({ ok: false, error: { code: "FORBIDDEN" } });
  });

  it("lets the picture and step 7 be skipped", async () => {
    const user = await newcomer();
    await chooseRoleAction({ role: "CLIENT" });
    await saveBasicInfoAction({ ...BASIC_INFO, languages: [] });
    await saveCompanyDetailsAction(COMPANY);
    expect(await skipStepAction({ step: 6 })).toMatchObject({ ok: true, data: { savedStep: 7 } });
    expect(await skipStepAction({ step: 7 })).toMatchObject({ ok: true, data: { savedStep: 8 } });
    expect(await savedStep(user.userId)).toBe(8);
    expect((await storedUser(user.userId)).avatar).toBeNull();
  });

  it("requires a language from freelancers on step 3", async () => {
    await newcomer();
    await chooseRoleAction({ role: "FREELANCER" });
    expect(await saveBasicInfoAction({ ...BASIC_INFO, languages: [] })).toMatchObject({
      ok: false,
      error: { code: "VALIDATION", fieldErrors: { languages: ["Add at least one language."] } },
    });
  });
});

describe("uploaded pictures", () => {
  it("refuses files that belong to someone else or were uploaded for another purpose", async () => {
    const other = await newcomer();
    await chooseRoleAction({ role: "FREELANCER" });
    const othersAvatar = await upload("AVATAR");

    const user = await newcomer();
    await chooseRoleAction({ role: "FREELANCER" });
    await saveBasicInfoAction(BASIC_INFO);
    const { categoryId, skillIds } = await taxonomy();
    await saveFreelancerDetailsAction(freelancerDetails(categoryId, skillIds));

    expect(await savePictureAction({ avatarFileId: othersAvatar.file })).toMatchObject({
      ok: false,
      error: { code: "VALIDATION", fieldErrors: { avatarFileId: expect.any(Array) } },
    });
    const portfolioImage = await upload("PORTFOLIO_IMAGE");
    expect(await savePictureAction({ avatarFileId: portfolioImage.file })).toMatchObject({
      ok: false,
      error: { code: "VALIDATION", fieldErrors: { avatarFileId: expect.any(Array) } },
    });
    const logo = await upload("COMPANY_LOGO");
    expect(await savePictureAction({ logoFileId: logo.file })).toMatchObject({
      ok: false,
      error: { code: "VALIDATION", fieldErrors: { logoFileId: ["Only client accounts have a company logo."] } },
    });
    expect(await savedStep(user.userId)).toBe(6);
    expect((await storedUser(other.userId)).avatar).toBeNull();
  });
});

describe("usernames", () => {
  it("refuses reserved, taken and malformed usernames on step 3", async () => {
    await createUser({ username: "taken-name" });
    const user = await newcomer();
    await chooseRoleAction({ role: "CLIENT" });
    const attempt = (username: string) => saveBasicInfoAction({ ...BASIC_INFO, username, languages: [] });

    expect(await attempt("admin")).toMatchObject({
      ok: false,
      error: { fieldErrors: { username: ["This username is reserved. Choose another."] } },
    });
    expect(await attempt("Taken-Name")).toMatchObject({
      ok: false,
      error: { fieldErrors: { username: ["This username is taken. Choose another."] } },
    });
    expect(await attempt("x")).toMatchObject({ ok: false, error: { code: "VALIDATION", fieldErrors: { username: expect.any(Array) } } });
    expect(await attempt("-dash-start")).toMatchObject({ ok: false, error: { code: "VALIDATION" } });
    expect(await savedStep(user.userId)).toBe(3);
    expect(await attempt("Fresh_Name")).toMatchObject({ ok: true });
    expect((await storedUser(user.userId)).username).toBe("fresh_name");
  });

  it("answers the live availability check", async () => {
    await createUser({ username: "taken-name" });
    const user = await newcomer();
    const current = (await storedUser(user.userId)).username ?? "";
    expect(await checkUsernameAction({ username: "Free-Name" })).toEqual({
      ok: true,
      data: { username: "free-name", status: "available", message: "This username is available." },
    });
    expect(await checkUsernameAction({ username: "taken-name" })).toMatchObject({ ok: true, data: { status: "taken" } });
    expect(await checkUsernameAction({ username: "support" })).toMatchObject({ ok: true, data: { status: "reserved" } });
    expect(await checkUsernameAction({ username: "a b" })).toMatchObject({ ok: true, data: { status: "invalid" } });
    expect(await checkUsernameAction({ username: current })).toMatchObject({ ok: true, data: { status: "current" } });
  });
});

describe("membership step", () => {
  it("keeps checkout closed until the email is verified", async () => {
    const user = await newcomer({ emailVerified: false });
    await chooseRoleAction({ role: "FREELANCER" });
    const actor = await signedInActor();
    expect(await catchError(createMembershipOrder(actor, { plan: "MONTHLY" }))).toBeInstanceOf(EmailNotVerifiedError);
    expect((await storedUser(user.userId)).emailVerified).toBe(false);
  });
});
