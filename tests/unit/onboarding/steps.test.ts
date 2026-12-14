import { describe, expect, it } from "vitest";
import {
  basicInfoSchema,
  chooseRoleSchema,
  destinationPath,
  effectiveSavedStep,
  freelancerBasicInfoSchema,
  isStepForRole,
  nextOnboardingStep,
  onboardingStepsFor,
  previousOnboardingStep,
  resolveOnboardingStep,
  skipStepSchema,
} from "@/lib/validation/onboarding";

describe("onboarding steps", () => {
  it("lists nine steps per role, skipping the other role's details step", () => {
    expect(onboardingStepsFor("FREELANCER").map((step) => step.step)).toEqual([1, 2, 3, 4, 6, 7, 8, 9, 10]);
    expect(onboardingStepsFor("CLIENT").map((step) => step.step)).toEqual([1, 2, 3, 5, 6, 7, 8, 9, 10]);
    expect(onboardingStepsFor(null)).toHaveLength(9);
    for (const role of ["FREELANCER", "CLIENT", null] as const) {
      for (const step of onboardingStepsFor(role)) {
        expect(step.title.length).toBeGreaterThan(0);
        expect(step.description.length).toBeGreaterThan(0);
        expect(step.why.length).toBeGreaterThan(0);
      }
    }
  });

  it("applies step 4 to freelancers and step 5 to clients only", () => {
    expect(isStepForRole(4, "FREELANCER")).toBe(true);
    expect(isStepForRole(4, "CLIENT")).toBe(false);
    expect(isStepForRole(5, "CLIENT")).toBe(true);
    expect(isStepForRole(5, "FREELANCER")).toBe(false);
    expect(isStepForRole(11, "CLIENT")).toBe(false);
    expect(isStepForRole(0, "CLIENT")).toBe(false);
  });

  it("skips the other role's step automatically when moving forward and back", () => {
    expect(nextOnboardingStep(3, "FREELANCER")).toBe(4);
    expect(nextOnboardingStep(4, "FREELANCER")).toBe(6);
    expect(nextOnboardingStep(3, "CLIENT")).toBe(5);
    expect(nextOnboardingStep(5, "CLIENT")).toBe(6);
    expect(nextOnboardingStep(9, "CLIENT")).toBe(10);
    expect(nextOnboardingStep(10, "CLIENT")).toBe(10);
    expect(previousOnboardingStep(6, "FREELANCER")).toBe(4);
    expect(previousOnboardingStep(6, "CLIENT")).toBe(5);
    expect(previousOnboardingStep(5, "CLIENT")).toBe(3);
    expect(previousOnboardingStep(2, "CLIENT")).toBeNull();
  });

  it("keeps people on step 2 until a role is chosen and on step 9 until they have membership access", () => {
    expect(effectiveSavedStep({ saved: 6, role: null, hasAccess: false })).toBe(2);
    expect(effectiveSavedStep({ saved: 1, role: "CLIENT", hasAccess: false })).toBe(2);
    expect(effectiveSavedStep({ saved: 10, role: "CLIENT", hasAccess: false })).toBe(9);
    expect(effectiveSavedStep({ saved: 10, role: "CLIENT", hasAccess: true })).toBe(10);
    expect(effectiveSavedStep({ saved: 5, role: "FREELANCER", hasAccess: false })).toBe(6);
    expect(effectiveSavedStep({ saved: undefined, role: "FREELANCER", hasAccess: false })).toBe(2);
  });

  it("opens a requested step only when it is saved already and applies to the role", () => {
    const freelancer = { saved: 7, role: "FREELANCER", hasAccess: false } as const;
    expect(resolveOnboardingStep({ ...freelancer, requested: "3" })).toEqual({ saved: 7, current: 3 });
    expect(resolveOnboardingStep({ ...freelancer, requested: "7" })).toEqual({ saved: 7, current: 7 });
    // Cannot skip ahead.
    expect(resolveOnboardingStep({ ...freelancer, requested: "8" })).toEqual({ saved: 7, current: 7 });
    expect(resolveOnboardingStep({ ...freelancer, requested: "10" })).toEqual({ saved: 7, current: 7 });
    // The other role's step and step 1 are never shown.
    expect(resolveOnboardingStep({ ...freelancer, requested: "5" })).toEqual({ saved: 7, current: 7 });
    expect(resolveOnboardingStep({ ...freelancer, requested: "1" })).toEqual({ saved: 7, current: 7 });
    // Junk falls back to the saved step.
    expect(resolveOnboardingStep({ ...freelancer, requested: "3abc" })).toEqual({ saved: 7, current: 7 });
    expect(resolveOnboardingStep({ ...freelancer, requested: undefined })).toEqual({ saved: 7, current: 7 });
    // Step 10 needs membership access.
    expect(resolveOnboardingStep({ saved: 10, role: "CLIENT", hasAccess: false, requested: "10" })).toEqual({ saved: 9, current: 9 });
    expect(resolveOnboardingStep({ saved: 10, role: "CLIENT", hasAccess: true, requested: "10" })).toEqual({ saved: 10, current: 10 });
  });

  it("maps welcome destinations to the role's pages and falls back to the dashboard", () => {
    expect(destinationPath("DASHBOARD", "FREELANCER")).toBe("/dashboard");
    expect(destinationPath("DASHBOARD", "CLIENT")).toBe("/client/dashboard");
    expect(destinationPath("FIND_WORK", "FREELANCER")).toBe("/dashboard/jobs");
    expect(destinationPath("POST_JOB", "CLIENT")).toBe("/client/jobs/create");
    expect(destinationPath("POST_JOB", "FREELANCER")).toBe("/dashboard");
    expect(destinationPath("PORTFOLIO", "CLIENT")).toBe("/client/dashboard");
  });
});

describe("onboarding step schemas", () => {
  it("accepts only the self-service roles", () => {
    expect(chooseRoleSchema.safeParse({ role: "FREELANCER" }).success).toBe(true);
    expect(chooseRoleSchema.safeParse({ role: "CLIENT" }).success).toBe(true);
    expect(chooseRoleSchema.safeParse({ role: "ADMIN" }).success).toBe(false);
    expect(chooseRoleSchema.safeParse({ role: "SUPER_ADMIN" }).success).toBe(false);
    expect(chooseRoleSchema.safeParse({}).success).toBe(false);
  });

  it("validates basic information and requires a language from freelancers", () => {
    const input = { fullName: "Meera Iyer", username: "Meera-Iyer", country: "India", city: "", languages: [] };
    const parsed = basicInfoSchema.parse(input);
    expect(parsed).toMatchObject({ username: "meera-iyer", city: null, languages: [] });
    expect(freelancerBasicInfoSchema.safeParse(input).success).toBe(false);
    expect(basicInfoSchema.safeParse({ ...input, country: "Atlantis" }).success).toBe(false);
    expect(basicInfoSchema.safeParse({ ...input, username: "admin" }).success).toBe(false);
    const duplicate = basicInfoSchema.safeParse({
      ...input,
      languages: [
        { name: "English", proficiency: "FLUENT" },
        { name: "english", proficiency: "NATIVE" },
      ],
    });
    expect(duplicate.success).toBe(false);
  });

  it("only lets the optional steps be skipped", () => {
    expect(skipStepSchema.safeParse({ step: 6 }).success).toBe(true);
    expect(skipStepSchema.safeParse({ step: 7 }).success).toBe(true);
    expect(skipStepSchema.safeParse({ step: 8 }).success).toBe(false);
    expect(skipStepSchema.safeParse({ step: 9 }).success).toBe(false);
  });
});
