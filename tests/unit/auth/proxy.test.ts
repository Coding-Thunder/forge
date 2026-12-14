import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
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
    for (const path of ["/jobs", "/dashboard", "/client/jobs/new", "/", "/apis"]) expect(matcher.test(path), path).toBe(true);
    for (const path of ["/api/uploads", "/api/auth/get-session", "/_next/static/chunk.js", "/favicon.ico", "/images/hero.webp"]) {
      expect(matcher.test(path), path).toBe(false);
    }
  });
});
