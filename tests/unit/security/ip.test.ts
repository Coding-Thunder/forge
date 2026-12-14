import { afterEach, describe, expect, it, vi } from "vitest";
import { EnvValidationError, parseEnv, resetEnvCache } from "@/lib/env";
import { getClientIp } from "@/server/security/ip";

const base = {
  NODE_ENV: "development",
  APP_URL: "http://localhost:3000",
  MONGODB_URI: "mongodb://127.0.0.1:27018/forge?replicaSet=rs0",
  BETTER_AUTH_SECRET: "forge-test-fixture-secret-not-for-production-48c",
};

function useClientIpHeader(name: string | undefined): void {
  if (name === undefined) vi.stubEnv("CLIENT_IP_HEADER", undefined);
  else vi.stubEnv("CLIENT_IP_HEADER", name);
  resetEnvCache();
}

afterEach(() => {
  vi.unstubAllEnvs();
  resetEnvCache();
});

describe("getClientIp without CLIENT_IP_HEADER (default)", () => {
  it("uses the right-most valid X-Forwarded-For entry, then X-Real-IP", () => {
    useClientIpHeader(undefined);
    expect(getClientIp(new Headers({ "x-forwarded-for": "198.51.100.1, 203.0.113.9" }))).toBe("203.0.113.9");
    expect(getClientIp(new Headers({ "x-forwarded-for": "203.0.113.9, not-an-ip" }))).toBe("203.0.113.9");
    expect(getClientIp(new Headers({ "x-real-ip": "203.0.113.10" }))).toBe("203.0.113.10");
    expect(getClientIp(new Headers({ "do-connecting-ip": "203.0.113.11" }))).toBeNull();
    expect(getClientIp(new Headers())).toBeNull();
  });
});

describe("getClientIp with CLIENT_IP_HEADER", () => {
  it("reads only the platform header", () => {
    useClientIpHeader("do-connecting-ip");
    expect(getClientIp(new Headers({ "do-connecting-ip": "203.0.113.20" }))).toBe("203.0.113.20");
    expect(getClientIp(new Headers({ "do-connecting-ip": "2001:DB8::7" }))).toBe("2001:db8::7");
    expect(getClientIp(new Headers({ "do-connecting-ip": "[2001:db8::8]:443" }))).toBe("2001:db8::8");
  });

  it("ignores a spoofed X-Forwarded-For and X-Real-IP while it is on", () => {
    useClientIpHeader("do-connecting-ip");
    const spoofed = new Headers({
      "do-connecting-ip": "203.0.113.21",
      "x-forwarded-for": "198.51.100.66, 198.51.100.67",
      "x-real-ip": "198.51.100.68",
    });
    expect(getClientIp(spoofed)).toBe("203.0.113.21");
  });

  it("returns null when the header is missing or not a single address, whatever else is sent", () => {
    useClientIpHeader("do-connecting-ip");
    expect(getClientIp(new Headers({ "x-forwarded-for": "198.51.100.66", "x-real-ip": "198.51.100.68" }))).toBeNull();
    expect(getClientIp(new Headers({ "do-connecting-ip": "203.0.113.22, 198.51.100.66" }))).toBeNull();
    expect(getClientIp(new Headers({ "do-connecting-ip": "not-an-ip" }))).toBeNull();
  });

  it("matches the header name case-insensitively", () => {
    useClientIpHeader("DO-Connecting-IP");
    expect(getClientIp(new Headers({ "do-connecting-ip": "203.0.113.23" }))).toBe("203.0.113.23");
  });
});

describe("CLIENT_IP_HEADER validation", () => {
  function problemsOf(value: string): string[] {
    try {
      parseEnv({ ...base, CLIENT_IP_HEADER: value });
      return [];
    } catch (error) {
      if (error instanceof EnvValidationError) return error.problems;
      throw error;
    }
  }

  it("accepts HTTP header names and stores them in lower case", () => {
    expect(parseEnv({ ...base, CLIENT_IP_HEADER: "Do-Connecting-IP" }).CLIENT_IP_HEADER).toBe("do-connecting-ip");
    expect(parseEnv({ ...base, CLIENT_IP_HEADER: " cf-connecting-ip " }).CLIENT_IP_HEADER).toBe("cf-connecting-ip");
    expect(parseEnv(base).CLIENT_IP_HEADER).toBeUndefined();
    expect(parseEnv({ ...base, CLIENT_IP_HEADER: "" }).CLIENT_IP_HEADER).toBeUndefined();
  });

  it("refuses values that are not a header name, without echoing them", () => {
    for (const value of ["do connecting ip", "x-ip: 1.2.3.4", "x-ip\r\nset-cookie", "do-connecting-ip,x-real-ip"]) {
      const problems = problemsOf(value);
      expect(problems, value).toHaveLength(1);
      expect(problems[0], value).toMatch(/^CLIENT_IP_HEADER: /);
      expect(problems[0], value).not.toContain(value);
    }
  });
});
