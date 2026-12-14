import mongoose from "mongoose";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { resetEnvCache } from "@/lib/env";
import { GET as authGet } from "@/app/api/auth/[...all]/route";
import { createPublicAction } from "@/server/actions/_lib/action";
import { getAuth } from "@/server/auth/auth";
import { setupTestDatabase } from "../../helpers/db";
import { setRequestHeaders } from "../../helpers/next";

/**
 * CLIENT_IP_HEADER (docs/ENVIRONMENT.md, docs/DEPLOY-TELOSFORGE.md Option A):
 * behind a platform that sets the client address in its own header on every
 * request (DigitalOcean App Platform: `do-connecting-ip`), FORGE's rate limits
 * and Better Auth read only that header, so a client-sent X-Forwarded-For
 * cannot move a visitor into another rate-limit bucket.
 */

setupTestDatabase();

const HEADER = "do-connecting-ip";
const ORIGIN = "http://localhost:3000";

beforeEach(() => {
  // Before Better Auth is first created in this file, so the option is part of the instance.
  vi.stubEnv("CLIENT_IP_HEADER", HEADER);
  resetEnvCache();
});

const contact = createPublicAction({
  name: "tests.client_ip_header",
  schema: z.object({ message: z.string().min(1) }),
  rateLimit: { limit: 2, windowSec: 600 },
  handler: async (input, { ip }) => ({ message: input.message, ip }),
});

describe("public action rate limits with CLIENT_IP_HEADER", () => {
  it("key on the platform header", async () => {
    setRequestHeaders({ [HEADER]: "203.0.113.30", "x-forwarded-for": "198.51.100.30" });
    expect(await contact({ message: "1" })).toEqual({ ok: true, data: { message: "1", ip: "203.0.113.30" } });
  });

  it("ignore a spoofed X-Forwarded-For: changing it does not reset the limit", async () => {
    for (const [index, spoofed] of ["198.51.100.31", "198.51.100.32", "198.51.100.33"].entries()) {
      setRequestHeaders({ [HEADER]: "203.0.113.31", "x-forwarded-for": spoofed });
      const result = await contact({ message: String(index) });
      if (index < 2) expect(result, spoofed).toMatchObject({ ok: true, data: { ip: "203.0.113.31" } });
      else expect(result, spoofed).toMatchObject({ ok: false, error: { code: "RATE_LIMITED" } });
    }
    setRequestHeaders({ [HEADER]: "203.0.113.32", "x-forwarded-for": "198.51.100.31" });
    expect(await contact({ message: "other visitor" })).toMatchObject({ ok: true, data: { ip: "203.0.113.32" } });
  });

  it("fall back to the shared unknown bucket when the header is missing, whatever X-Forwarded-For says", async () => {
    setRequestHeaders({ "x-forwarded-for": "198.51.100.40" });
    expect(await contact({ message: "1" })).toEqual({ ok: true, data: { message: "1", ip: null } });
    setRequestHeaders({ "x-forwarded-for": "198.51.100.41", "x-real-ip": "198.51.100.42" });
    expect(await contact({ message: "2" })).toEqual({ ok: true, data: { message: "2", ip: null } });
    setRequestHeaders({ "x-forwarded-for": "198.51.100.43" });
    expect(await contact({ message: "3" })).toMatchObject({ ok: false, error: { code: "RATE_LIMITED" } });
  });
});

describe("Better Auth with CLIENT_IP_HEADER", () => {
  it("is configured to read only the platform header", async () => {
    const auth = await getAuth();
    expect(auth.options.advanced?.ipAddress?.ipAddressHeaders).toEqual([HEADER]);
  });

  it("keys its rate limits on the platform header and ignores X-Forwarded-For", async () => {
    const response = await authGet(
      new Request(`${ORIGIN}/api/auth/get-session`, { headers: { [HEADER]: "203.0.113.50", "x-forwarded-for": "198.51.100.50" } }),
    );
    expect(response.status).toBe(200);
    const db = mongoose.connection.db;
    if (!db) throw new Error("not connected");
    const keys = (await db.collection<{ key: string }>("rateLimits").find({}).toArray()).map((entry) => entry.key);
    expect(keys).toContain("203.0.113.50|/get-session");
    expect(keys.some((key) => key.includes("198.51.100.50"))).toBe(false);
  });
});
