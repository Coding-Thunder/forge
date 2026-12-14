import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { resetEnvCache } from "@/lib/env";
import { config, proxy } from "@/proxy";

const ORIGIN = "http://localhost:3000";

function request(path: string, init: { method?: string; cookie?: string; headers?: Record<string, string> } = {}): NextRequest {
  const headers = new Headers(init.headers);
  if (init.cookie) headers.set("cookie", init.cookie);
  return new NextRequest(new URL(path, ORIGIN), { method: init.method ?? "GET", headers });
}

/** The request headers the proxy forwards to the page (Next.js encodes them on the response). */
function forwarded(response: Response, name: string): string | null {
  return response.headers.get(`x-middleware-request-${name}`);
}

describe("proxy", () => {
  it("sends signed-out visitors of protected pages to the login page", () => {
    const response = proxy(request("/client/jobs?status=open"));
    expect(response.status).toBe(307);
    const location = new URL(response.headers.get("location") ?? "");
    expect(location.pathname).toBe("/login");
    expect(location.searchParams.get("next")).toBe("/client/jobs?status=open");

    for (const path of [
      "/dashboard",
      "/admin/users/1",
      "/onboarding",
      "/client",
      "/membership/status",
      "/invoices/abc",
      "/explore",
      "/jobs/react-developer",
      "/freelancers/priya",
    ]) {
      expect(proxy(request(path)).status, path).toBe(307);
    }
  });

  it("lets requests with a session cookie through and passes the path on", () => {
    for (const cookie of ["forge.session_token=abc.def", "__Secure-forge.session_token=abc.def"]) {
      const response = proxy(request("/dashboard/proposals?page=2", { cookie }));
      expect(response.headers.get("location")).toBeNull();
      expect(response.headers.get("x-middleware-next")).toBe("1");
      expect(forwarded(response, "x-forge-pathname")).toBe("/dashboard/proposals");
      expect(forwarded(response, "x-forge-search")).toBe("?page=2");
    }
  });

  it("leaves public pages, look-alike paths and form posts alone", () => {
    for (const path of ["/", "/pricing", "/categories", "/login", "/client-portal", "/administration", "/jobsite"]) {
      expect(proxy(request(path)).headers.get("location"), path).toBeNull();
    }
    expect(proxy(request("/client/jobs", { method: "POST" })).headers.get("location")).toBeNull();
    expect(proxy(request("/dashboard", { cookie: "forge.session_token=" })).status).toBe(307);
  });

  it("overwrites path headers sent by the client", () => {
    const response = proxy(request("/pricing", { headers: { "x-forge-pathname": "/admin", "x-forge-search": "?x=1" } }));
    expect(forwarded(response, "x-forge-pathname")).toBe("/pricing");
    expect(forwarded(response, "x-forge-search")).toBe("");
  });

  it("does not run for API routes or static files", () => {
    const matcher = new RegExp(`^${config.matcher[0]}$`);
    for (const path of ["/jobs", "/dashboard", "/client/jobs/new", "/", "/apis", "/login", "/pricing", "/invoices/abc"]) {
      expect(matcher.test(path), path).toBe(true);
    }
    for (const path of [
      "/api/uploads",
      "/api/auth/get-session",
      "/_next/static/chunks/main.js",
      "/_next/static/css/app.css",
      "/_next/static/media/font.woff2",
      "/_next/image",
      "/favicon.ico",
      "/icon.svg",
      "/robots.txt",
      "/sitemap.xml",
      "/images/hero.webp",
    ]) {
      expect(matcher.test(path), path).toBe(false);
    }
  });
});

describe("proxy Content-Security-Policy", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    resetEnvCache();
  });

  /** Fixture values only: a production build with test-only settings. */
  function stubProductionBuild(options: { local: boolean }): void {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("APP_URL", options.local ? "http://127.0.0.1:3200" : "https://forge.example.test");
    vi.stubEnv("EMAIL_TRANSPORT", options.local ? "outbox" : "resend");
    vi.stubEnv("RESEND_API_KEY", "re_test_fixture_not_a_key");
    vi.stubEnv("STORAGE_DRIVER", options.local ? "local" : "s3");
    vi.stubEnv("S3_BUCKET", "forge-test-fixture");
    vi.stubEnv("S3_ACCESS_KEY", "fixture-access-key");
    vi.stubEnv("S3_SECRET_KEY", "fixture-secret-key");
    vi.stubEnv("S3_PUBLIC_URL", "https://files.forge.example.test/public");
    vi.stubEnv("FORGE_ALLOW_DEV_SERVICES_IN_PRODUCTION", options.local ? "true" : "false");
    if (options.local) {
      vi.stubEnv("RAZORPAY_KEY_ID", "rzp_test_fixture000000");
      vi.stubEnv("RAZORPAY_KEY_SECRET", "fixture-key-secret");
      vi.stubEnv("RAZORPAY_WEBHOOK_SECRET", "fixture-webhook-secret");
      vi.stubEnv("RAZORPAY_API_BASE_URL", "http://127.0.0.1:4010");
      vi.stubEnv("RAZORPAY_CHECKOUT_URL", "http://127.0.0.1:4010/v1/checkout.js");
    }
    resetEnvCache();
  }

  function policyOf(response: Response): string | null {
    return response.headers.get("content-security-policy");
  }

  it("sets the policy on pages and login redirects of a production server", () => {
    stubProductionBuild({ local: false });
    for (const response of [proxy(request("/pricing")), proxy(request("/dashboard")), proxy(request("/dashboard", { cookie: "__Secure-forge.session_token=a.b" }))]) {
      const policy = policyOf(response);
      expect(policy).toContain("default-src 'self'");
      expect(policy).toContain("script-src 'self' 'unsafe-inline' https://checkout.razorpay.com");
      expect(policy).toContain("img-src 'self' data: blob: https://files.forge.example.test https://*.razorpay.com");
      expect(policy).toContain("frame-ancestors 'none'");
    }
  });

  it("sets the policy with the configured simulator in a local production build", () => {
    stubProductionBuild({ local: true });
    const policy = policyOf(proxy(request("/membership/checkout")));
    expect(policy).toContain("script-src 'self' 'unsafe-inline' http://127.0.0.1:4010");
    expect(policy).toContain("connect-src 'self' https://api.razorpay.com https://lumberjack.razorpay.com http://127.0.0.1:4010");
  });

  it("sets no policy in development or tests", () => {
    expect(policyOf(proxy(request("/pricing")))).toBeNull();
    vi.stubEnv("NODE_ENV", "development");
    resetEnvCache();
    expect(policyOf(proxy(request("/pricing")))).toBeNull();
    expect(policyOf(proxy(request("/dashboard")))).toBeNull();
  });
});
