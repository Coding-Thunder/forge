import { existsSync } from "node:fs";
import path from "node:path";
import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import { GET as getFile } from "@/app/api/files/[...key]/route";
import { GET as getNotificationSummary } from "@/app/api/notifications/summary/route";
import { POST as upload } from "@/app/api/uploads/route";
import { UPLOAD_PURPOSES, type UploadPurpose } from "@/lib/domain/enums";
import { ROUTE_ACCESS } from "@/server/access/policy";
import { startSupportViewAction } from "@/server/actions/support-view";
import { toObjectId } from "@/server/db/dto";
import { FileModel } from "@/server/models/file";
import { SubscriptionModel } from "@/server/models/subscription";
import { UserModel } from "@/server/models/user";
import { MEMBERSHIP_EXEMPT_UPLOAD_PURPOSES, storeUpload, type FileRefDTO } from "@/server/storage";
import { getViewer } from "@/server/auth/viewer";
import { listConversations } from "@/server/services/messaging/read";
import { actorFromUser, createConversation, createJob, createPlatformSettings, createUser, type MembershipFixture } from "../../factories";
import { setupTestDatabase } from "../../helpers/db";
import { setRequestHeaders } from "../../helpers/next";
import { createPasswordUser, requestFrom, signIn } from "../auth/helpers";
import { fileOf, PDF_BYTES, PNG_BYTES } from "../../unit/auth/file-fixtures";

/**
 * The Payment Shield on route handlers reached directly (docs/ARCHITECTURE.md
 * §18, §20): uploads by purpose, private file reads, the notification
 * summary, and every member-only API route in the policy.
 */

setupTestDatabase();

const ORIGIN = "http://localhost:3000";
const WITHOUT_ACCESS = ["none", "pending", "failed", "expired", "refunded", "revoked"] as const satisfies readonly MembershipFixture[];
const MEMBER_ONLY_PURPOSES = UPLOAD_PURPOSES.filter((purpose) => !MEMBERSHIP_EXEMPT_UPLOAD_PURPOSES.has(purpose));

async function signedIn(options: Parameters<typeof createPasswordUser>[0] = {}) {
  const user = await createPasswordUser(options);
  await signIn(user.email);
  requestFrom("198.51.100.90");
  return user;
}

/** A sample file the purpose accepts: an image for profile pictures, a PDF otherwise. */
function sampleFor(purpose: string): { bytes: Uint8Array; name: string } {
  return MEMBERSHIP_EXEMPT_UPLOAD_PURPOSES.has(purpose as UploadPurpose)
    ? { bytes: PNG_BYTES, name: "picture.png" }
    : { bytes: PDF_BYTES, name: "brief.pdf" };
}

function uploadRequest(purpose: string, origin: string | null = ORIGIN): NextRequest {
  const sample = sampleFor(purpose);
  const form = new FormData();
  form.set("purpose", purpose);
  form.set("file", fileOf(sample.bytes, sample.name));
  return new NextRequest(`${ORIGIN}/api/uploads`, { method: "POST", body: form, headers: origin ? { origin } : {} });
}

async function readFile(ref: FileRefDTO): Promise<Response> {
  const key = ref.url.replace("/api/files/", "");
  return getFile(new NextRequest(`${ORIGIN}${ref.url}`), { params: Promise.resolve({ key: key.split("/") }) });
}

async function errorCode(response: Response): Promise<string | undefined> {
  const body = (await response.json()) as { error?: { code?: string } };
  return body.error?.code;
}

describe("POST /api/uploads", () => {
  it.each(WITHOUT_ACCESS)("%s: profile images upload, every other purpose answers 402 and stores nothing", async (fixture) => {
    await signedIn({ role: "FREELANCER", membership: fixture });
    for (const purpose of MEMBERSHIP_EXEMPT_UPLOAD_PURPOSES) {
      expect((await upload(uploadRequest(purpose))).status, purpose).toBe(201);
    }
    const stored = await FileModel.countDocuments();
    for (const purpose of MEMBER_ONLY_PURPOSES) {
      const response = await upload(uploadRequest(purpose));
      expect(response.status, purpose).toBe(402);
      expect(await errorCode(response), purpose).toBe("MEMBERSHIP_REQUIRED");
    }
    expect(await FileModel.countDocuments()).toBe(stored);
  });

  it.each(["active", "complimentary"] as const)("%s: members upload for every purpose", async (fixture) => {
    await signedIn({ role: "CLIENT", membership: fixture });
    for (const purpose of UPLOAD_PURPOSES) {
      expect((await upload(uploadRequest(purpose))).status, purpose).toBe(201);
    }
  });

  it("lets accounts that are still onboarding upload profile images only", async () => {
    await signedIn({ role: null });
    expect((await upload(uploadRequest("AVATAR"))).status).toBe(201);
    expect((await upload(uploadRequest("COMPANY_LOGO"))).status).toBe(201);
    expect((await upload(uploadRequest("JOB_ATTACHMENT"))).status).toBe(402);
  });

  it("does not take a disguised purpose for an exempt one", async () => {
    await signedIn({ role: "FREELANCER", membership: "none" });
    for (const purpose of ["avatar", " AVATAR", "AVATAR ", "AVATAR,JOB_ATTACHMENT", "PORTFOLIO_IMAGE\u0000", "__proto__", "constructor"]) {
      const response = await upload(uploadRequest(purpose));
      expect(response.status, JSON.stringify(purpose)).toBe(422);
    }
    expect(await FileModel.countDocuments()).toBe(0);
  });

  it("refuses signed-out, cross-site and support-view uploads before looking at membership", async () => {
    expect((await upload(uploadRequest("AVATAR"))).status).toBe(401);
    await signedIn({ role: "FREELANCER", membership: "none" });
    expect((await upload(uploadRequest("JOB_ATTACHMENT", "https://evil.example"))).status).toBe(403);
    expect((await upload(uploadRequest("JOB_ATTACHMENT", null))).status).toBe(403);

    const target = await createPasswordUser({ role: "CLIENT", membership: "active" });
    const admin = await createPasswordUser({ role: "ADMIN" });
    await signIn(admin.email);
    requestFrom("198.51.100.91");
    expect(await startSupportViewAction({ userId: target.userId, reason: "Customer cannot attach a brief." })).toMatchObject({ ok: true });
    const response = await upload(uploadRequest("JOB_ATTACHMENT"));
    expect(response.status).toBe(403);
    expect(await errorCode(response)).toBe("READ_ONLY");
  });
});

describe("GET /api/files/<key>", () => {
  it("lets owners open their own private files whatever their membership says", async () => {
    const owner = await signedIn({ role: "CLIENT", membership: "active" });
    const ownerDoc = await UserModel.findById(owner.userId).orFail();
    const ref = await storeUpload(actorFromUser(ownerDoc), "JOB_ATTACHMENT", fileOf(PDF_BYTES, "brief.pdf"));
    // The membership ends; the owner's own files stay reachable (§18).
    await SubscriptionModel.updateOne({ user: toObjectId(owner.userId) }, { $set: { currentPeriodEnd: new Date(Date.now() - 1000) } });
    expect((await readFile(ref)).status).toBe(200);
  });

  it("answers 402 to a party without membership, 200 to a member party and 404 to strangers", async () => {
    const client = await createUser({ role: "CLIENT" });
    const ref = await storeUpload(actorFromUser(client), "JOB_ATTACHMENT", fileOf(PDF_BYTES, "brief.pdf"));
    await createJob({ client: client._id, attachments: [{ ...ref, file: toObjectId(ref.file) }] });

    await signedIn({ role: "FREELANCER", membership: "expired" });
    const unpaid = await readFile(ref);
    expect(unpaid.status).toBe(402);
    expect(await errorCode(unpaid)).toBe("MEMBERSHIP_REQUIRED");

    await signedIn({ role: "FREELANCER", membership: "active" });
    expect((await readFile(ref)).status).toBe(200);

    // A private file nobody shared with this member stays invisible.
    const other = await createUser({ role: "CLIENT" });
    const unshared = await storeUpload(actorFromUser(other), "PROPOSAL_ATTACHMENT", fileOf(PDF_BYTES, "terms.pdf"));
    expect((await readFile(unshared)).status).toBe(404);

    setRequestHeaders({});
    await signedIn({ role: "CLIENT", membership: "none" });
    expect((await readFile(unshared)).status).toBe(404);
  });

  it("needs a session for private files and nothing for public ones", async () => {
    const owner = await createUser({ role: "FREELANCER" });
    const attachment = await storeUpload(actorFromUser(owner), "DELIVERABLE", fileOf(PDF_BYTES, "handover.pdf"));
    const avatar = await storeUpload(actorFromUser(owner), "AVATAR", fileOf(PNG_BYTES, "me.png"));
    expect((await readFile(attachment)).status).toBe(401);
    expect((await readFile(avatar)).status).toBe(200);
  });
});

describe("GET /api/notifications/summary", () => {
  it.each(WITHOUT_ACCESS)("%s: the bell keeps working", async (fixture) => {
    await signedIn({ role: "CLIENT", membership: fixture });
    expect((await getNotificationSummary()).status).toBe(200);
  });

  it("works during onboarding and answers 401 when signed out", async () => {
    expect((await getNotificationSummary()).status).toBe(401);
    await signedIn({ role: null });
    expect((await getNotificationSummary()).status).toBe(200);
  });

  it("counts unread messages for members, the same total /messages shows", async () => {
    const member = await signedIn({ role: "CLIENT" });
    const other = await createUser({ role: "FREELANCER" });
    const me = toObjectId(member.userId);
    await createConversation({ participants: [me, other._id], unread: [{ user: me, count: 2 }, { user: other._id, count: 0 }] });
    await createConversation({
      participants: [me, other._id],
      context: { type: "PROPOSAL", job: (await createJob({ client: me }))._id },
      unread: [{ user: me, count: 3 }],
    });
    const body = (await (await getNotificationSummary()).json()) as { unreadMessages: number };
    expect(body.unreadMessages).toBe(5);
    const viewer = await getViewer();
    if (!viewer) throw new Error("expected a signed-in viewer");
    expect((await listConversations(viewer, { page: 1, pageSize: 20 })).unreadTotal).toBe(5);
  });

  it.each(WITHOUT_ACCESS)("%s: shows no unread messages count (messages are for members)", async (fixture) => {
    const account = await signedIn({ role: "FREELANCER", membership: fixture });
    const other = await createUser({ role: "CLIENT" });
    const me = toObjectId(account.userId);
    await createConversation({ participants: [other._id, me], unread: [{ user: me, count: 4 }] });
    const body = (await (await getNotificationSummary()).json()) as { unreadMessages: number };
    expect(body.unreadMessages).toBe(0);
  });
});

describe("member-only API routes in the policy", () => {
  const memberOnly = ROUTE_ACCESS.filter((entry) => entry.kind === "api" && entry.membership === "required");
  const sample = (pattern: string) =>
    pattern.replace(/\[\.\.\.[^\]]+\]/g, "a/b").replace(/\[[^\]]+\]/g, "65f0c0ffee0000000000abcd");
  const paramsOf = (pattern: string) =>
    Object.fromEntries(
      [...pattern.matchAll(/\[(\.\.\.)?([^\]]+)\]/g)].map((match) => [match[2] ?? "", match[1] ? ["a", "b"] : "65f0c0ffee0000000000abcd"]),
    );

  it("lists some (the conversation routes)", () => {
    expect(memberOnly.map((entry) => entry.pattern)).toEqual(expect.arrayContaining(["/api/conversations"]));
  });

  it.each(memberOnly.map((entry) => entry.pattern))("%s answers 402 to a signed-in account without membership", async (pattern) => {
    const file = path.join(process.cwd(), "src/app", pattern, "route.ts");
    // Feature routes land later; each one is checked as soon as it exists.
    if (!existsSync(file)) return;
    await createPlatformSettings();
    await signedIn({ role: "CLIENT", membership: "none" });
    const handlers = (await import(file)) as Record<string, unknown>;
    const context = { params: Promise.resolve(paramsOf(pattern)) };
    for (const method of ["GET", "POST", "PUT", "PATCH", "DELETE"] as const) {
      const handler = handlers[method];
      if (typeof handler !== "function") continue;
      const request = new NextRequest(`${ORIGIN}${sample(pattern)}`, {
        method,
        headers: { origin: ORIGIN, "content-type": "application/json" },
        ...(method === "GET" ? {} : { body: "{}" }),
      });
      const response = (await handler(request, context)) as Response;
      if (method === "GET") expect(response.status, `${method} ${pattern}`).toBe(402);
      else expect(response.status, `${method} ${pattern}`).toBeGreaterThanOrEqual(400);
    }
  });
});
