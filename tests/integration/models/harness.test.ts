import mongoose from "mongoose";
import { cookies, headers } from "next/headers";
import { notFound, redirect, unstable_rethrow } from "next/navigation";
import { revalidatePath, revalidateTag } from "next/cache";
import { after } from "next/server";
import { describe, expect, it } from "vitest";
import { env } from "@/lib/env";
import { supportsTransactions } from "@/server/db/connect";
import { ProductionSafetyError } from "@/server/db/safety";
import { UserModel } from "@/server/models/user";
import { clearDatabase, setupTestDatabase } from "../../helpers/db";
import { catchError } from "../../helpers/errors";
import { TEST_BETTER_AUTH_SECRET, TEST_DB_PREFIX } from "../../helpers/env";
import {
  expectNotFound,
  expectRedirect,
  flushAfterTasks,
  getCookieStore,
  getRevalidatedPaths,
  getRevalidatedTags,
  setCookies,
  setRequestHeaders,
} from "../../helpers/next";

setupTestDatabase();

function captureError(run: () => unknown): unknown {
  try {
    run();
  } catch (error) {
    return error;
  }
  return undefined;
}

describe("test harness", () => {
  it("gives the file its own database on a replica set", async () => {
    expect(env().MONGODB_DB_NAME).toMatch(new RegExp(`^${TEST_DB_PREFIX}[a-f0-9]{12}$`));
    expect(mongoose.connection.db?.databaseName).toBe(env().MONGODB_DB_NAME);
    expect(env().BETTER_AUTH_SECRET).toBe(TEST_BETTER_AUTH_SECRET);
    expect(env().BETTER_AUTH_SECRET).toHaveLength(48);
    expect(env().EMAIL_TRANSPORT).toBe("outbox");
    expect(env().STORAGE_DRIVER).toBe("local");
    expect(env().RAZORPAY_KEY_ID).toBeUndefined();
    expect(await supportsTransactions()).toBe(true);
  });

  it("builds unique indexes before tests run", async () => {
    await UserModel.create({ fullName: "Asha Verma", email: "asha.verma@example.test" });
    await expect(UserModel.create({ fullName: "Asha V", email: "asha.verma@example.test" })).rejects.toMatchObject({
      code: 11000,
    });
  });

  it("clears documents between tests", async () => {
    expect(await UserModel.countDocuments()).toBe(0);
  });

  it("mocks request headers and cookies as promises", async () => {
    setRequestHeaders({ "x-forge-pathname": "/dashboard", "user-agent": "vitest" });
    setCookies({ "forge.session_token": "abc 123" });

    const requestHeaders = await headers();
    expect(requestHeaders.get("x-forge-pathname")).toBe("/dashboard");
    expect(requestHeaders.get("cookie")).toBe("forge.session_token=abc%20123");

    const store = await cookies();
    expect(store.get("forge.session_token")?.value).toBe("abc 123");
    store.set("forge_support", "signed", { httpOnly: true, sameSite: "lax", maxAge: 1800 });
    store.delete("forge.session_token");
    expect(getCookieStore().get("forge_support")).toMatchObject({ value: "signed", httpOnly: true, sameSite: "lax" });
    expect(getCookieStore().has("forge.session_token")).toBe(false);
  });

  it("resets request state after each test", async () => {
    expect((await headers()).get("x-forge-pathname")).toBeNull();
    expect((await cookies()).size).toBe(0);
  });

  it("throws Next control-flow errors that unstable_rethrow recognises", async () => {
    const target = await expectRedirect(
      (async () => {
        redirect("/login?next=%2Fdashboard");
      })(),
      "/login",
    );
    expect(target).toBe("/login?next=%2Fdashboard");
    await expectNotFound(
      (async () => {
        notFound();
      })(),
    );

    const wrapped = new Error("wrapper", { cause: captureError(() => redirect("/admin")) });
    expect(() => unstable_rethrow(wrapped)).toThrow("NEXT_REDIRECT");
    expect(() => unstable_rethrow(new Error("ordinary"))).not.toThrow();
  });

  it("records cache revalidation and runs after() tasks", async () => {
    revalidatePath("/jobs");
    revalidateTag("taxonomy", "max");
    expect(getRevalidatedPaths()).toEqual(["/jobs"]);
    expect(getRevalidatedTags()).toEqual([{ kind: "revalidateTag", tag: "taxonomy", profile: "max" }]);

    let ran = false;
    after(async () => {
      ran = true;
    });
    await flushAfterTasks();
    expect(ran).toBe(true);
  });
});

describe("production-data guards in the harness", () => {
  let markedDatabase = "";

  it("refuses to clear a database marked production", async () => {
    const db = mongoose.connection.db;
    if (!db) throw new Error("not connected");
    markedDatabase = db.databaseName;
    await UserModel.create({ fullName: "Kept Here", email: "kept@forge.test" });
    await db
      .collection<{ _id: string; environment: string }>("forgeMeta")
      .insertOne({ _id: "environment", environment: "production" });
    expect(await catchError(clearDatabase())).toBeInstanceOf(ProductionSafetyError);
    expect(await UserModel.countDocuments()).toBe(1);
  });

  it("then continues on a fresh database with every index built, leaving the marked one untouched", async () => {
    const db = mongoose.connection.db;
    if (!db) throw new Error("not connected");
    expect(markedDatabase).not.toBe("");
    expect(db.databaseName).not.toBe(markedDatabase);
    expect(db.databaseName.startsWith(TEST_DB_PREFIX)).toBe(true);
    expect(env().MONGODB_DB_NAME).toBe(db.databaseName);
    expect(await UserModel.countDocuments()).toBe(0);

    const untouched = mongoose.connection.getClient().db(markedDatabase);
    expect(await untouched.collection("users").countDocuments()).toBe(1);

    await UserModel.create({ fullName: "First", email: "same@forge.test" });
    const duplicate = await catchError(UserModel.create({ fullName: "Second", email: "same@forge.test" }));
    expect(duplicate).toMatchObject({ code: 11000 });
  });
});
