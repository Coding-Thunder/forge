import { describe, expect, it } from "vitest";
import { isValidSlug, randomSlugSuffix, SLUG_PATTERN, slugify, uniqueSlug } from "@/lib/slug";

describe("slugify", () => {
  it.each([
    ["Senior React & Node.js developer", "senior-react-and-node-js-developer"],
    ["  Hello,   World!  ", "hello-world"],
    ["Café crème brûlée", "cafe-creme-brulee"],
    ["Don't stop", "dont-stop"],
    ["Rock ’n’ roll", "rock-n-roll"],
    ["CI/CD pipelines", "ci-cd-pipelines"],
    ["---", ""],
    ["हिंदी", ""],
  ])("%j → %j", (text, slug) => {
    expect(slugify(text)).toBe(slug);
  });

  it("cuts long text at a word boundary within the limit", () => {
    const slug = slugify("build a modern responsive dashboard for our logistics company with live tracking", 40);
    expect(slug.length).toBeLessThanOrEqual(40);
    expect(slug).toBe("build-a-modern-responsive-dashboard-for");
    expect(isValidSlug(slug)).toBe(true);
  });

  it("cuts mid-word when there is no usable boundary", () => {
    expect(slugify("a-supercalifragilisticexpialidocious", 20)).toBe("a-supercalifragilist");
  });
});

describe("uniqueSlug", () => {
  it("appends the given suffix", () => {
    expect(uniqueSlug("Logo design for a café", "k3x9q2")).toBe("logo-design-for-a-cafe-k3x9q2");
  });

  it("falls back to 'item' for text without usable characters", () => {
    expect(uniqueSlug("!!!", "abc123")).toBe("item-abc123");
  });

  it("appends a random 6-character base36 suffix by default", () => {
    const slug = uniqueSlug("Mobile app");
    expect(slug).toMatch(/^mobile-app-[a-z0-9]{6}$/);
    expect(SLUG_PATTERN.test(slug)).toBe(true);
  });
});

describe("randomSlugSuffix", () => {
  it("returns lowercase base36 of the requested length", () => {
    for (let index = 0; index < 50; index += 1) {
      expect(randomSlugSuffix()).toMatch(/^[a-z0-9]{6}$/);
    }
    expect(randomSlugSuffix(12)).toMatch(/^[a-z0-9]{12}$/);
  });

  it("is not constant", () => {
    const values = new Set(Array.from({ length: 20 }, () => randomSlugSuffix()));
    expect(values.size).toBeGreaterThan(15);
  });
});

describe("isValidSlug", () => {
  it.each([
    ["web-development", true],
    ["a", true],
    ["3d-printing", true],
    ["Web-Development", false],
    ["-leading", false],
    ["trailing-", false],
    ["double--dash", false],
    ["space here", false],
    ["", false],
  ])("%j → %s", (value, valid) => {
    expect(isValidSlug(value)).toBe(valid);
  });
});
