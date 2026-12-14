import { describe, expect, it, vi } from "vitest";
import { GET as health } from "@/app/api/health/route";
import { recordAudit, recordAuditBestEffort } from "@/server/audit";
import type { Viewer } from "@/server/auth/viewer";
import { withTransaction } from "@/server/db/transaction";
import { logger } from "@/server/logger";
import { AuditLogModel } from "@/server/models/audit-log";
import { setupTestDatabase } from "../../helpers/db";
import { catchError } from "../../helpers/errors";
import { setRequestHeaders } from "../../helpers/next";
import { actorFromUser, createAdminUser, createClientUser } from "../../factories";

setupTestDatabase();

describe("recordAudit", () => {
  it("records who did what, from where, with secrets redacted", async () => {
    const admin = await createAdminUser();
    const client = await createClientUser();
    setRequestHeaders({ "x-forwarded-for": "203.0.113.200", "user-agent": "Mozilla/5.0 test" });
    await recordAudit({
      actor: actorFromUser(admin),
      action: "admin.user_suspended",
      targetType: "user",
      targetId: client._id.toHexString(),
      targetUserId: client._id.toHexString(),
      metadata: { reason: "Spam", password: "hunter2", nested: { apiKey: "k" } },
    });
    const entry = await AuditLogModel.findOne().lean();
    expect(entry).toMatchObject({
      actorRole: "ADMIN",
      action: "admin.user_suspended",
      targetType: "user",
      targetId: client._id.toHexString(),
      ip: "203.0.113.200",
      userAgent: "Mozilla/5.0 test",
      metadata: { reason: "Spam", password: "[redacted]", nested: { apiKey: "[redacted]" } },
      supportSession: null,
    });
    expect(entry?.actor?.toHexString()).toBe(admin._id.toHexString());
    expect(entry?.targetUser?.toHexString()).toBe(client._id.toHexString());
  });

  it("attributes actions during a support view to the admin", async () => {
    const admin = await createAdminUser();
    const client = await createClientUser();
    const viewer: Viewer = {
      ...actorFromUser(client),
      supportView: {
        sessionId: "0123456789abcdef01234567",
        adminId: admin._id.toHexString(),
        adminName: admin.fullName,
        adminRole: "ADMIN",
        startedAt: new Date().toISOString(),
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
        reason: "Looking into a reported conversation.",
        canViewMessages: false,
      },
    };
    await recordAudit({ actor: viewer, action: "support_view.conversation_viewed", targetType: "conversation", targetId: "c1" });
    const entry = await AuditLogModel.findOne().lean();
    expect(entry?.actor?.toHexString()).toBe(admin._id.toHexString());
    expect(entry?.actorRole).toBe("ADMIN");
    expect(entry?.supportSession?.toHexString()).toBe("0123456789abcdef01234567");
  });

  it("records system actions and follows the caller's transaction", async () => {
    await recordAudit({ actor: null, action: "maintenance.ran", targetType: "system" });
    await catchError(
      withTransaction(async (session) => {
        await recordAudit({ actor: null, action: "rolled.back", targetType: "system", session });
        throw new Error("roll back");
      }),
    );
    expect((await AuditLogModel.find().lean()).map((entry) => [entry.action, entry.actor, entry.ip])).toEqual([
      ["maintenance.ran", null, null],
    ]);
  });

  it("logs instead of throwing in best-effort mode", async () => {
    const logError = vi.spyOn(logger, "error").mockImplementation(() => undefined);
    await recordAuditBestEffort({ actor: null, action: "x".repeat(500), targetType: "system" });
    expect(logError).toHaveBeenCalledWith("audit.write_failed", expect.objectContaining({ action: "x".repeat(500) }));
    expect(await AuditLogModel.countDocuments()).toBe(0);
  });
});

describe("GET /api/health", () => {
  it("reports the database as up", async () => {
    const response = await health();
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const body = (await response.json()) as { status: string; database: string; time: string };
    expect(body).toEqual({ status: "ok", database: "up", time: expect.any(String) });
    expect(Number.isNaN(Date.parse(body.time))).toBe(false);
  });
});
