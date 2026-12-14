import { readFile } from "node:fs/promises";
import path from "node:path";
import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import { GET as getFile } from "@/app/api/files/[...key]/route";
import { POST as upload } from "@/app/api/uploads/route";
import { env } from "@/lib/env";
import type { Actor, Viewer } from "@/server/auth/viewer";
import { NO_MEMBERSHIP, type Membership } from "@/server/billing/entitlements";
import { toObjectId } from "@/server/db/dto";
import {
  DemoRestrictedError,
  MembershipRequiredError,
  NotFoundError,
  UnauthenticatedError,
  ValidationError,
} from "@/server/errors";
import { FileModel } from "@/server/models/file";
import { UserModel } from "@/server/models/user";
import {
  assertCanReadFile,
  attachFileContext,
  getFileUrl,
  getOwnedFileRefs,
  sanitizeFileName,
  storeUpload,
  type FileRefDTO,
} from "@/server/storage";
import { setupTestDatabase } from "../../helpers/db";
import { catchError } from "../../helpers/errors";
import {
  actorFromUser,
  createAdminUser,
  createClientUser,
  createContract,
  createConversation,
  createDispute,
  createFreelancerUser,
  createJob,
  createJobInvitation,
  createMessage,
  createMilestone,
  createProposal,
  createUser,
} from "../../factories";
import { createPasswordUser, grantMembership, signIn } from "../auth/helpers";
import {
  DOCX_BYTES,
  fileOf,
  JPEG_BYTES,
  PDF_BYTES,
  PNG_BYTES,
  TEXT_BYTES,
  ZIP_BYTES,
} from "../../unit/auth/file-fixtures";

setupTestDatabase();

const ORIGIN = "http://localhost:3000";

type UserDoc = Awaited<ReturnType<typeof createUser>>;

/** Services trust the membership computed for the request; these tests set it directly. */
const MEMBER: Membership = { ...NO_MEMBERSHIP, status: "ACTIVE", hasAccess: true };

function actorOf(user: UserDoc, membership: Membership = MEMBER): Actor {
  return { ...actorFromUser(user), membership };
}

async function newActor(overrides: Parameters<typeof createUser>[0] = {}) {
  const user = await createUser(overrides);
  return { user, actor: actorOf(user) };
}

function viewerOf(user: UserDoc, supportView: Viewer["supportView"] = null, membership: Membership = MEMBER): Viewer {
  return { ...actorOf(user, membership), supportView };
}

function keyOf(ref: FileRefDTO): string {
  return ref.url.replace("/api/files/", "");
}

describe("storeUpload", () => {
  it("stores a public avatar under a random key and records it", async () => {
    const { actor } = await newActor();
    const ref = await storeUpload(actor, "AVATAR", fileOf(PNG_BYTES, "My Photo.png", "image/png"));
    expect(ref).toMatchObject({ name: "My Photo.png", size: PNG_BYTES.length, mimeType: "image/png" });
    expect(ref.url).toMatch(/^\/api\/files\/public\/avatar\/\d{4}\/\d{2}\/[a-f0-9]{32}\.png$/);

    const doc = await FileModel.findById(ref.file).lean();
    expect(doc).toMatchObject({ visibility: "PUBLIC", purpose: "AVATAR", mimeType: "image/png", isDemo: false, contexts: [] });
    expect(doc?.owner.toHexString()).toBe(actor.id);
    const stored = await readFile(path.join(env().LOCAL_STORAGE_DIR, ...keyOf(ref).split("/")));
    expect(new Uint8Array(stored)).toEqual(PNG_BYTES);
    expect(await getFileUrl(ref.file)).toBe(ref.url);
  });

  it("keeps attachments private and recognises Office files, ZIP archives and text", async () => {
    const { actor } = await newActor();
    const docx = await storeUpload(actor, "PROPOSAL_ATTACHMENT", fileOf(DOCX_BYTES, "proposal.docx"));
    const zip = await storeUpload(actor, "DELIVERABLE", fileOf(ZIP_BYTES, "assets.zip"));
    const text = await storeUpload(actor, "MESSAGE_ATTACHMENT", fileOf(TEXT_BYTES, "notes.txt"));
    const pdf = await storeUpload(actor, "DISPUTE_EVIDENCE", fileOf(PDF_BYTES, "invoice.pdf"));
    expect(docx.mimeType).toBe("application/vnd.openxmlformats-officedocument.wordprocessingml.document");
    expect(zip.mimeType).toBe("application/zip");
    expect(text.mimeType).toBe("text/plain");
    expect(pdf.mimeType).toBe("application/pdf");
    for (const ref of [docx, zip, text, pdf]) expect(ref.url).toMatch(/^\/api\/files\/private\//);
  });

  it("trusts the bytes, not the name or the browser's type", async () => {
    const { actor } = await newActor();
    const swapped = await storeUpload(actor, "AVATAR", fileOf(PNG_BYTES, "photo.jpg", "image/jpeg"));
    expect(swapped.mimeType).toBe("image/png");
    expect(swapped.url).toMatch(/\.png$/);

    const disguised = await catchError(storeUpload(actor, "AVATAR", fileOf(PDF_BYTES, "avatar.png", "image/png")));
    expect(disguised).toBeInstanceOf(ValidationError);
    const fakeDocx = await catchError(storeUpload(actor, "PROPOSAL_ATTACHMENT", fileOf(ZIP_BYTES, "brief.docx")));
    expect((fakeDocx as ValidationError).fieldErrors?.file?.[0]).toMatch(/does not match/);
    const binaryText = await catchError(storeUpload(actor, "MESSAGE_ATTACHMENT", fileOf(Uint8Array.from([0, 1, 2, 3, 255]), "notes.txt")));
    expect(binaryText).toBeInstanceOf(ValidationError);
  });

  it("enforces the extension allow-list and the size limit per purpose", async () => {
    const { actor } = await newActor();
    const html = await catchError(storeUpload(actor, "MESSAGE_ATTACHMENT", fileOf(TEXT_BYTES, "page.html", "text/html")));
    expect((html as ValidationError).fieldErrors?.file?.[0]).toMatch(/not accepted/);
    const pdfAvatar = await catchError(storeUpload(actor, "AVATAR", fileOf(PDF_BYTES, "cv.pdf")));
    expect(pdfAvatar).toBeInstanceOf(ValidationError);
    const noExtension = await catchError(storeUpload(actor, "AVATAR", fileOf(PNG_BYTES, "avatar")));
    expect(noExtension).toBeInstanceOf(ValidationError);
    const empty = await catchError(storeUpload(actor, "AVATAR", fileOf(new Uint8Array(0), "empty.png")));
    expect((empty as ValidationError).fieldErrors?.file).toEqual(["The file is empty."]);

    const big = new Uint8Array(2 * 1024 * 1024 + 1);
    big.set(PNG_BYTES);
    const tooBig = await catchError(storeUpload(actor, "AVATAR", fileOf(big, "big.png")));
    expect((tooBig as ValidationError).fieldErrors?.file).toEqual(["The file is larger than 2 MB."]);
    expect(await FileModel.countDocuments()).toBe(0);
  });

  it("refuses uploads from demo accounts", async () => {
    const { actor } = await newActor({ isDemo: true });
    expect(await catchError(storeUpload(actor, "AVATAR", fileOf(JPEG_BYTES, "a.jpg")))).toBeInstanceOf(DemoRestrictedError);
  });

  it("cleans file names", () => {
    expect(sanitizeFileName("../../etc/passwd.txt")).toBe("passwd.txt");
    expect(sanitizeFileName("C:\\Users\\me\\report final.pdf")).toBe("report final.pdf");
    expect(sanitizeFileName("invoice\u202Efdp.exe")).toBe("invoicefdp.exe");
    expect(sanitizeFileName('a<b>"c".pdf')).toBe("a_b__c_.pdf");
    expect(sanitizeFileName(".hidden")).toBe("hidden");
    expect(sanitizeFileName(`${"x".repeat(300)}.pdf`)).toHaveLength(200);
    expect(sanitizeFileName(`${"x".repeat(300)}.pdf`).endsWith(".pdf")).toBe(true);
  });
});

describe("attaching files", () => {
  it("returns FileRefs only for the actor's own files of the right purpose", async () => {
    const { actor } = await newActor();
    const { actor: other } = await newActor();
    const first = await storeUpload(actor, "PROPOSAL_ATTACHMENT", fileOf(PDF_BYTES, "a.pdf"));
    const second = await storeUpload(actor, "PROPOSAL_ATTACHMENT", fileOf(TEXT_BYTES, "b.txt"));
    const avatar = await storeUpload(actor, "AVATAR", fileOf(PNG_BYTES, "me.png"));
    const foreign = await storeUpload(other, "PROPOSAL_ATTACHMENT", fileOf(PDF_BYTES, "c.pdf"));

    const refs = await getOwnedFileRefs(actor, [second.file, first.file, second.file.toUpperCase()], {
      purposes: ["PROPOSAL_ATTACHMENT"],
    });
    expect(refs.map((ref) => ref.file)).toEqual([second.file, first.file]);

    const stolen = await catchError(getOwnedFileRefs(actor, [first.file, foreign.file]));
    expect((stolen as ValidationError).fieldErrors?.attachments?.[0]).toMatch(/could not be found/);
    const wrongPurpose = await catchError(getOwnedFileRefs(actor, [avatar.file], { purposes: ["PROPOSAL_ATTACHMENT"], field: "files" }));
    expect((wrongPurpose as ValidationError).fieldErrors?.files?.[0]).toMatch(/cannot be used here/);
    expect(await getOwnedFileRefs(actor, [])).toEqual([]);
  });

  it("records contexts only on the actor's own files", async () => {
    const { actor } = await newActor();
    const { actor: other } = await newActor();
    const mine = await storeUpload(actor, "PROPOSAL_ATTACHMENT", fileOf(PDF_BYTES, "a.pdf"));
    const theirs = await storeUpload(other, "PROPOSAL_ATTACHMENT", fileOf(PDF_BYTES, "b.pdf"));
    const proposalId = toObjectId("0123456789abcdef01234567").toHexString();
    await attachFileContext(actor, [mine.file, theirs.file], { type: "PROPOSAL", id: proposalId });
    await attachFileContext(actor, [mine.file], { type: "PROPOSAL", id: proposalId });
    expect((await FileModel.findById(mine.file).lean())?.contexts).toHaveLength(1);
    expect((await FileModel.findById(theirs.file).lean())?.contexts).toHaveLength(0);
  });
});

describe("Payment Shield", () => {
  it("lets non-members upload profile images only", async () => {
    const user = await createFreelancerUser();
    const nonMember = actorOf(user, NO_MEMBERSHIP);
    for (const purpose of ["AVATAR", "COMPANY_LOGO", "PORTFOLIO_IMAGE"] as const) {
      await expect(storeUpload(nonMember, purpose, fileOf(PNG_BYTES, "me.png"))).resolves.toMatchObject({ mimeType: "image/png" });
    }
    for (const purpose of ["JOB_ATTACHMENT", "PROPOSAL_ATTACHMENT", "MESSAGE_ATTACHMENT", "DELIVERABLE", "DISPUTE_EVIDENCE"] as const) {
      expect(await catchError(storeUpload(nonMember, purpose, fileOf(PDF_BYTES, "a.pdf"))), purpose).toBeInstanceOf(
        MembershipRequiredError,
      );
    }
    expect(await FileModel.countDocuments({ owner: user._id })).toBe(3);
  });

  it("lets owners and admins read private files, and parties only with a membership", async () => {
    const freelancer = await createFreelancerUser();
    const client = await createClientUser();
    const stranger = await createFreelancerUser();
    const admin = await createAdminUser();
    const job = await createJob({ client: client._id, visibility: "INVITE_ONLY" });
    const ref = await storeUpload(actorOf(freelancer), "PROPOSAL_ATTACHMENT", fileOf(PDF_BYTES, "plan.pdf"));
    await createProposal({ job: job._id, freelancer: freelancer._id, attachments: [{ ...ref, file: toObjectId(ref.file) }] });

    await expect(assertCanReadFile(viewerOf(freelancer, null, NO_MEMBERSHIP), ref.file)).resolves.toBeUndefined();
    await expect(assertCanReadFile(viewerOf(admin, null, { ...NO_MEMBERSHIP, status: "STAFF", hasAccess: true }), ref.file)).resolves.toBeUndefined();
    expect(await catchError(assertCanReadFile(viewerOf(client, null, NO_MEMBERSHIP), ref.file))).toBeInstanceOf(MembershipRequiredError);
    await expect(assertCanReadFile(viewerOf(client), ref.file)).resolves.toBeUndefined();
    expect(await catchError(assertCanReadFile(viewerOf(stranger, null, NO_MEMBERSHIP), ref.file))).toBeInstanceOf(NotFoundError);
  });
});

describe("assertCanReadFile", () => {
  it("lets anyone read public files and only signed-in viewers try private ones", async () => {
    const { actor } = await newActor();
    const avatar = await storeUpload(actor, "AVATAR", fileOf(PNG_BYTES, "me.png"));
    const pdf = await storeUpload(actor, "PROPOSAL_ATTACHMENT", fileOf(PDF_BYTES, "a.pdf"));
    await expect(assertCanReadFile(null, avatar.file)).resolves.toBeUndefined();
    expect(await catchError(assertCanReadFile(null, pdf.file))).toBeInstanceOf(UnauthenticatedError);
    expect(await catchError(assertCanReadFile(null, "not-an-id"))).toBeInstanceOf(NotFoundError);
  });

  it("opens proposal attachments to the freelancer, the job's client and permitted admins", async () => {
    const freelancer = await createFreelancerUser();
    const stranger = await createClientUser();
    const admin = await createAdminUser();
    const ref = await storeUpload(actorOf(freelancer), "PROPOSAL_ATTACHMENT", fileOf(PDF_BYTES, "plan.pdf"));
    const proposal = await createProposal({ freelancer: freelancer._id, attachments: [{ ...ref, file: toObjectId(ref.file) }] });
    const client = await UserModel.findById(proposal.client).orFail();

    await expect(assertCanReadFile(viewerOf(freelancer), ref.file)).resolves.toBeUndefined();
    // Found through the proposal's FileRef, before any context is recorded.
    await expect(assertCanReadFile(viewerOf(client), ref.file)).resolves.toBeUndefined();
    await expect(assertCanReadFile(viewerOf(admin), ref.file)).resolves.toBeUndefined();
    expect(await catchError(assertCanReadFile(viewerOf(stranger), ref.file))).toBeInstanceOf(NotFoundError);
  });

  it("uses recorded contexts for conversations and hides message files in support view without Super Admin access", async () => {
    const sender = await createFreelancerUser();
    const recipient = await createClientUser();
    const admin = await createAdminUser();
    const superAdmin = await createAdminUser({ role: "SUPER_ADMIN" });
    const conversation = await createConversation({ participants: [recipient._id, sender._id] });
    const ref = await storeUpload(actorOf(sender), "MESSAGE_ATTACHMENT", fileOf(TEXT_BYTES, "brief.txt"));
    await attachFileContext(actorOf(sender), [ref.file], { type: "CONVERSATION", id: conversation._id.toHexString() });

    await expect(assertCanReadFile(viewerOf(recipient), ref.file)).resolves.toBeUndefined();
    // Plain admins cannot read message content; Super Admins can.
    expect(await catchError(assertCanReadFile(viewerOf(admin), ref.file))).toBeInstanceOf(NotFoundError);
    await expect(assertCanReadFile(viewerOf(superAdmin), ref.file)).resolves.toBeUndefined();

    const supportInfo = {
      sessionId: "0123456789abcdef01234567",
      adminId: admin._id.toHexString(),
      adminName: admin.fullName,
      adminRole: "ADMIN" as const,
      startedAt: new Date().toISOString(),
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
      reason: "Checking a reported conversation.",
      canViewMessages: false,
    };
    expect(await catchError(assertCanReadFile(viewerOf(recipient, supportInfo), ref.file))).toBeInstanceOf(NotFoundError);
    await expect(assertCanReadFile(viewerOf(recipient, { ...supportInfo, canViewMessages: true }), ref.file)).resolves.toBeUndefined();
  });

  it("finds message attachments through the message when no context was recorded", async () => {
    const sender = await createFreelancerUser();
    const recipient = await createClientUser();
    const outsider = await createClientUser();
    const conversation = await createConversation({ participants: [recipient._id, sender._id] });
    const ref = await storeUpload(actorOf(sender), "MESSAGE_ATTACHMENT", fileOf(TEXT_BYTES, "notes.txt"));
    await createMessage({ conversation: conversation._id, sender: sender._id, attachments: [{ ...ref, file: toObjectId(ref.file) }] });
    await expect(assertCanReadFile(viewerOf(recipient), ref.file)).resolves.toBeUndefined();
    expect(await catchError(assertCanReadFile(viewerOf(outsider), ref.file))).toBeInstanceOf(NotFoundError);
  });

  it("opens deliverables and dispute evidence to the contract's parties", async () => {
    const contract = await createContract();
    const milestone = await createMilestone({ contract: contract._id });
    const dispute = await createDispute({ contract: contract._id });
    const client = await UserModel.findById(contract.client).orFail();
    const freelancer = await UserModel.findById(contract.freelancer).orFail();
    const stranger = await createFreelancerUser();

    const deliverable = await storeUpload(actorOf(freelancer), "DELIVERABLE", fileOf(ZIP_BYTES, "handover.zip"));
    await attachFileContext(actorOf(freelancer), [deliverable.file], { type: "MILESTONE", id: milestone._id.toHexString() });
    const evidence = await storeUpload(actorOf(client), "DISPUTE_EVIDENCE", fileOf(PDF_BYTES, "timeline.pdf"));
    await attachFileContext(actorOf(client), [evidence.file], { type: "DISPUTE", id: dispute._id.toHexString() });

    await expect(assertCanReadFile(viewerOf(client), deliverable.file)).resolves.toBeUndefined();
    await expect(assertCanReadFile(viewerOf(freelancer), evidence.file)).resolves.toBeUndefined();
    expect(await catchError(assertCanReadFile(viewerOf(stranger), deliverable.file))).toBeInstanceOf(NotFoundError);
    expect(await catchError(assertCanReadFile(viewerOf(stranger), evidence.file))).toBeInstanceOf(NotFoundError);
  });

  it("opens job attachments to whoever may see the job", async () => {
    const client = await createClientUser();
    const browsing = await createFreelancerUser();
    const invited = await createFreelancerUser();
    const ref = await storeUpload(actorOf(client), "JOB_ATTACHMENT", fileOf(PDF_BYTES, "brief.pdf"));
    const attachments = [{ ...ref, file: toObjectId(ref.file) }];

    const draft = await createJob({ client: client._id, status: "DRAFT", attachments });
    expect(await catchError(assertCanReadFile(viewerOf(browsing), ref.file))).toBeInstanceOf(NotFoundError);
    await draft.updateOne({ $set: { status: "OPEN" } });
    await expect(assertCanReadFile(viewerOf(browsing), ref.file)).resolves.toBeUndefined();

    await draft.updateOne({ $set: { visibility: "INVITE_ONLY" } });
    expect(await catchError(assertCanReadFile(viewerOf(browsing), ref.file))).toBeInstanceOf(NotFoundError);
    await createJobInvitation({ job: draft._id, freelancer: invited._id });
    await expect(assertCanReadFile(viewerOf(invited), ref.file)).resolves.toBeUndefined();
  });
});

describe("upload and file routes", () => {
  function uploadRequest(form: FormData, origin: string | null = ORIGIN): NextRequest {
    return new NextRequest(`${ORIGIN}/api/uploads`, {
      method: "POST",
      body: form,
      headers: origin ? { origin } : {},
    });
  }

  function formWith(bytes: Uint8Array, name: string, purpose: string): FormData {
    const form = new FormData();
    form.set("purpose", purpose);
    form.set("file", fileOf(bytes, name));
    return form;
  }

  async function readRoute(key: string) {
    return getFile(new NextRequest(`${ORIGIN}/api/files/${key}`), { params: Promise.resolve({ key: key.split("/") }) });
  }

  it("uploads for a signed-in user from the app's own origin", async () => {
    expect((await upload(uploadRequest(formWith(PNG_BYTES, "me.png", "AVATAR")))).status).toBe(401);

    const user = await createPasswordUser({ membership: "none" });
    await signIn(user.email);
    expect((await upload(uploadRequest(formWith(PNG_BYTES, "me.png", "AVATAR"), "https://evil.example"))).status).toBe(403);
    const bad = await upload(uploadRequest(formWith(PNG_BYTES, "me.png", "SELFIE")));
    expect(bad.status).toBe(422);
    expect(await bad.json()).toMatchObject({ error: { code: "VALIDATION", fieldErrors: { purpose: [expect.any(String)] } } });

    const response = await upload(uploadRequest(formWith(PNG_BYTES, "me.png", "AVATAR")));
    expect(response.status).toBe(201);
    const body = (await response.json()) as { file: FileRefDTO };
    expect(body.file).toMatchObject({ name: "me.png", mimeType: "image/png", size: PNG_BYTES.length });

    // Attachments need a membership (§18); profile images do not.
    const attachment = await upload(uploadRequest(formWith(PDF_BYTES, "brief.pdf", "JOB_ATTACHMENT")));
    expect(attachment.status).toBe(402);
    expect(await attachment.json()).toMatchObject({ error: { code: "MEMBERSHIP_REQUIRED" } });
    await grantMembership(user.userId);
    expect((await upload(uploadRequest(formWith(PDF_BYTES, "brief.pdf", "JOB_ATTACHMENT")))).status).toBe(201);
  });

  it("serves public files to anyone with safe headers", async () => {
    const { actor } = await newActor();
    const ref = await storeUpload(actor, "AVATAR", fileOf(PNG_BYTES, "me.png"));
    const response = await readRoute(keyOf(ref));
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("image/png");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(response.headers.get("content-security-policy")).toContain("sandbox");
    expect(response.headers.get("cache-control")).toBe("public, max-age=31536000, immutable");
    expect(response.headers.get("content-disposition")).toMatch(/^inline; filename="me.png"/);
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(PNG_BYTES);
  });

  it("serves private files only to people who may read them, as downloads", async () => {
    const owner = await createPasswordUser();
    const ownerDoc = await UserModel.findById(owner.userId).orFail();
    const ref = await storeUpload(actorOf(ownerDoc), "PROPOSAL_ATTACHMENT", fileOf(PDF_BYTES, "plan.pdf"));

    expect((await readRoute(keyOf(ref))).status).toBe(401);
    const stranger = await createPasswordUser();
    await signIn(stranger.email);
    expect((await readRoute(keyOf(ref))).status).toBe(404);

    await signIn(owner.email);
    const response = await readRoute(keyOf(ref));
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("application/pdf");
    expect(response.headers.get("content-disposition")).toMatch(/^attachment; filename="plan.pdf"/);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect((await readRoute("private/proposal-attachment/2026/12/not-a-key.pdf")).status).toBe(404);
    expect((await readRoute("../../etc/passwd")).status).toBe(404);
  });
});
