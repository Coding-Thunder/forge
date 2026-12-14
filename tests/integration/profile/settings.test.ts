import { describe, expect, it } from "vitest";
import { deactivateAccountAction, updateAccountAction, updateNotificationPrefsAction } from "@/server/actions/account";
import { getAuth } from "@/server/auth/auth";
import { getViewer } from "@/server/auth/viewer";
import { toObjectId } from "@/server/db/dto";
import { DemoRestrictedError } from "@/server/errors";
import { AuditLogModel } from "@/server/models/audit-log";
import { JobModel } from "@/server/models/job";
import { JobInvitationModel } from "@/server/models/job-invitation";
import { ProposalModel } from "@/server/models/proposal";
import { UserModel } from "@/server/models/user";
import { deactivateAccount, updateNotificationPrefs } from "@/server/services/profile/account";
import { setupTestDatabase } from "../../helpers/db";
import { catchError } from "../../helpers/errors";
import { createActor, createContract, createJob, createJobInvitation, createProposal, createUser } from "../../factories";
import { signIn } from "../auth/helpers";
import { signedIn } from "./helpers";

setupTestDatabase();

async function sessionCount(userId: string): Promise<number> {
  const context = await (await getAuth()).$context;
  return (await context.internalAdapter.listSessions(userId)).length;
}

async function storedUser(userId: string) {
  return UserModel.findById(userId).orFail().lean();
}

describe("account details", () => {
  it("changes the name and username without a membership and audits the username change", async () => {
    const user = await signedIn({ role: "FREELANCER", membership: "none" });
    expect(await updateAccountAction({ fullName: "  Meera Iyer Rao ", username: "Meera-Rao" })).toEqual({
      ok: true,
      data: { fullName: "Meera Iyer Rao", username: "meera-rao" },
      message: "Account details saved",
    });
    expect(await storedUser(user.userId)).toMatchObject({ fullName: "Meera Iyer Rao", username: "meera-rao" });
    const audits = await AuditLogModel.find({ action: "account.username_changed", targetId: user.userId }).lean();
    expect(audits).toHaveLength(1);
    expect(audits[0]?.metadata).toMatchObject({ from: user.username, to: "meera-rao" });

    // Saving the same username again is not a change.
    expect(await updateAccountAction({ fullName: "Meera Rao", username: "meera-rao" })).toMatchObject({ ok: true });
    expect(await AuditLogModel.countDocuments({ action: "account.username_changed", targetId: user.userId })).toBe(1);
  });

  it("refuses reserved, taken and malformed usernames", async () => {
    await createUser({ username: "already-here" });
    const user = await signedIn({ role: "CLIENT" });
    expect(await updateAccountAction({ fullName: "Kabir Das", username: "already-here" })).toMatchObject({
      ok: false,
      error: { code: "VALIDATION", fieldErrors: { username: ["This username is taken. Choose another."] } },
    });
    expect(await updateAccountAction({ fullName: "Kabir Das", username: "settings" })).toMatchObject({
      ok: false,
      error: { code: "VALIDATION", fieldErrors: { username: ["This username is reserved. Choose another."] } },
    });
    expect(await updateAccountAction({ fullName: "Kabir Das", username: "kabir das" })).toMatchObject({
      ok: false,
      error: { code: "VALIDATION", fieldErrors: { username: expect.any(Array) } },
    });
    expect(await updateAccountAction({ fullName: "K", username: "kabir-das" })).toMatchObject({
      ok: false,
      error: { code: "VALIDATION", fieldErrors: { fullName: expect.any(Array) } },
    });
    expect((await storedUser(user.userId)).username).toBe(user.username);
  });
});

describe("email preferences", () => {
  it("saves the four preferences without a membership", async () => {
    const user = await signedIn({ role: "CLIENT", membership: "none" });
    const prefs = { emailMessages: false, emailProposals: true, emailContracts: false, emailMarketing: true };
    expect(await updateNotificationPrefsAction(prefs)).toEqual({ ok: true, data: prefs, message: "Email preferences saved" });
    expect((await storedUser(user.userId)).notificationPrefs).toMatchObject(prefs);
  });
});

describe("deactivation", () => {
  it("asks for the username first", async () => {
    const user = await signedIn({ role: "FREELANCER" });
    expect(await deactivateAccountAction({ confirmUsername: "someone-else" })).toMatchObject({
      ok: false,
      error: { code: "VALIDATION", fieldErrors: { confirmUsername: ["Type your username exactly as shown."] } },
    });
    expect((await storedUser(user.userId)).status).toBe("ACTIVE");
  });

  it.each(["PENDING_ACCEPTANCE", "ACTIVE", "DISPUTED"] as const)("is refused while a contract is %s", async (status) => {
    const user = await signedIn({ role: "CLIENT" });
    await createContract({ client: toObjectId(user.userId), status });
    const job = await createJob({ client: toObjectId(user.userId) });
    expect(await deactivateAccountAction({ confirmUsername: user.username ?? "" })).toMatchObject({
      ok: false,
      error: { code: "CONFLICT" },
    });
    expect((await storedUser(user.userId)).status).toBe("ACTIVE");
    expect((await JobModel.findById(job._id).orFail().lean()).status).toBe("OPEN");
    expect(await sessionCount(user.userId)).toBe(1);
  });

  it("closes a client's listings, deactivates the account and signs out every session", async () => {
    const user = await signedIn({ role: "CLIENT", membership: "none" });
    await signIn(user.email); // a second browser
    expect(await sessionCount(user.userId)).toBe(2);
    const client = toObjectId(user.userId);
    await createContract({ client, status: "COMPLETED" });
    const open = await createJob({ client });
    const paused = await createJob({ client, status: "PAUSED" });
    const draft = await createJob({ client, status: "DRAFT", publishedAt: null });
    const invitation = await createJobInvitation({ job: open._id });

    expect(await deactivateAccountAction({ confirmUsername: ` ${(user.username ?? "").toUpperCase()} ` })).toEqual({
      ok: true,
      data: { redirectTo: "/" },
      message: "Your account is deactivated",
    });

    expect(await storedUser(user.userId)).toMatchObject({ status: "DEACTIVATED", statusReason: "Deactivated by the account owner." });
    for (const job of [open, paused, draft]) {
      expect((await JobModel.findById(job._id).orFail().lean()).status).toBe("CLOSED");
    }
    expect((await JobInvitationModel.findById(invitation._id).orFail().lean()).status).toBe("EXPIRED");
    expect(await AuditLogModel.countDocuments({ action: "account.deactivated", targetId: user.userId })).toBe(1);
    expect(await sessionCount(user.userId)).toBe(0);
    expect(await getViewer()).toBeNull();
    await expect(signIn(user.email)).rejects.toThrow();
  });

  it("withdraws a freelancer's open proposals", async () => {
    const user = await signedIn({ role: "FREELANCER" });
    const proposal = await createProposal({ freelancer: toObjectId(user.userId) });
    expect(await deactivateAccountAction({ confirmUsername: user.username ?? "" })).toMatchObject({ ok: true });
    expect((await ProposalModel.findById(proposal._id).orFail().lean()).status).toBe("WITHDRAWN");
    expect((await storedUser(user.userId)).status).toBe("DEACTIVATED");
  });
});

describe("sample accounts", () => {
  it("cannot change settings or deactivate", async () => {
    const { user, actor } = await createActor({ role: "CLIENT", isDemo: true });
    const prefs = { emailMessages: false, emailProposals: false, emailContracts: false, emailMarketing: false };
    expect(await catchError(updateNotificationPrefs(actor, prefs))).toBeInstanceOf(DemoRestrictedError);
    expect(await catchError(deactivateAccount(actor, { confirmUsername: user.username ?? "" }))).toBeInstanceOf(DemoRestrictedError);
    expect((await storedUser(user._id.toHexString())).status).toBe("ACTIVE");
  });
});
