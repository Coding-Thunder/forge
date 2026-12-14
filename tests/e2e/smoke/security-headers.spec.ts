// What: the request-time Content-Security-Policy of the production build (src/proxy.ts, src/server/security/csp.ts): pages and the sign-in redirect carry it, with the configured Razorpay checkout origin (here the local simulator); route handlers, static files and metadata files do not. Every spec's page-health check fails on console errors, so a policy that blocked anything FORGE loads would fail those specs as well.
// Inputs: the app under test (the standalone server with the E2E environment) and the simulator address it is configured with.
// Outputs: Playwright results tagged @smoke and @security-headers.
import { SIM_URL } from "../support/constants";
import { expect, test } from "../support/fixtures";

const SIM_ORIGIN = new URL(SIM_URL).origin;

/** A policy as directive name -> sources, in the order sent. */
function directivesOf(policy: string): Map<string, string[]> {
  const directives = new Map<string, string[]>();
  for (const part of policy.split(";")) {
    const [name, ...values] = part.trim().split(/\s+/);
    if (name) directives.set(name, values);
  }
  return directives;
}

test.describe("security headers", { tag: ["@smoke", "@security-headers"] }, () => {
  test("pages carry the Content-Security-Policy with the configured checkout origin; route handlers and static files do not", async ({ page }) => {
    const response = await page.goto("/");
    expect(response?.ok(), "the home page loads").toBe(true);
    const policy = response?.headers()["content-security-policy"] ?? "";
    expect(policy, "the home page has a Content-Security-Policy").not.toBe("");

    const directives = directivesOf(policy);
    expect([...directives.keys()]).toEqual([
      "default-src",
      "script-src",
      "style-src",
      "img-src",
      "font-src",
      "connect-src",
      "frame-src",
      "object-src",
      "base-uri",
      "form-action",
      "frame-ancestors",
    ]);
    expect(directives.get("default-src")).toEqual(["'self'"]);
    expect(directives.get("script-src")).toEqual(["'self'", "'unsafe-inline'", SIM_ORIGIN]);
    expect(directives.get("img-src")).toEqual(["'self'", "data:", "blob:", "https://*.razorpay.com"]);
    expect(directives.get("connect-src")).toEqual(["'self'", "https://api.razorpay.com", "https://lumberjack.razorpay.com", SIM_ORIGIN]);
    expect(directives.get("frame-src")).toEqual(["https://api.razorpay.com", "https://checkout.razorpay.com", SIM_ORIGIN]);
    expect(directives.get("object-src")).toEqual(["'none'"]);
    expect(directives.get("frame-ancestors")).toEqual(["'none'"]);

    // A signed-out visit to a member page is sent to sign in by the proxy, with the same policy.
    const redirect = await page.request.get("/dashboard", { maxRedirects: 0 });
    expect(redirect.status()).toBe(307);
    expect(redirect.headers()["content-security-policy"]).toBe(policy);

    // Outside the proxy matcher: route handlers, built static files, metadata files.
    const script = await page.locator('script[src^="/_next/static/"]').first().getAttribute("src");
    expect(script, "the home page loads a built script").toBeTruthy();
    for (const path of ["/api/health", "/robots.txt", script ?? ""]) {
      const unmatched = await page.request.get(path);
      expect(unmatched.ok(), `${path} loads`).toBe(true);
      expect(unmatched.headers()["content-security-policy"], `${path} has no page policy`).toBeUndefined();
    }
  });
});
