import { describe, expect, it } from "vitest";
import { describeDatabaseTarget, formatDatabaseTarget, isLoopbackHost } from "@/server/db/safety";

describe("isLoopbackHost", () => {
  it.each([
    ["127.0.0.1", true],
    ["127.0.0.1:27018", true],
    ["127.10.20.30:27017", true],
    ["localhost", true],
    ["LOCALHOST:27017", true],
    ["[::1]:27017", true],
    ["::1", true],
    ["10.0.0.5:27017", false],
    ["db.internal:27017", false],
    ["cluster0.abcde.mongodb.net", false],
    ["localhost.evil.example", false],
    ["127.0.0.1.nip.io", false],
    ["", false],
  ])("%s -> %s", (host, expected) => {
    expect(isLoopbackHost(host)).toBe(expected);
  });
});

describe("describeDatabaseTarget", () => {
  it("parses the local development replica set", () => {
    const target = describeDatabaseTarget("mongodb://127.0.0.1:27018/forge?replicaSet=rs0");
    expect(target).toEqual({ scheme: "mongodb", hosts: ["127.0.0.1:27018"], database: "forge", loopbackOnly: true });
  });

  it("never treats SRV connection strings as local", () => {
    const target = describeDatabaseTarget("mongodb+srv://user:pa55@cluster0.abcde.mongodb.net/forge?retryWrites=true");
    expect(target.loopbackOnly).toBe(false);
    expect(target.hosts).toEqual(["cluster0.abcde.mongodb.net"]);
  });

  it("drops credentials and never includes them in the formatted output", () => {
    const target = describeDatabaseTarget("mongodb://admin:s3cr%40t@db1.example.com:27017,db2.example.com:27017/app?authSource=admin");
    const formatted = formatDatabaseTarget(target);
    expect(formatted).toBe("mongodb://db1.example.com:27017,db2.example.com:27017/app");
    expect(formatted).not.toContain("admin:");
    expect(formatted).not.toContain("s3cr");
    expect(target.loopbackOnly).toBe(false);
  });

  it("is not local when any member of a host list is remote", () => {
    const target = describeDatabaseTarget("mongodb://127.0.0.1:27017,db.example.com:27017/forge");
    expect(target.loopbackOnly).toBe(false);
  });

  it("applies a database-name override", () => {
    const target = describeDatabaseTarget("mongodb://localhost:27018/?replicaSet=rs0", "forge_e2e");
    expect(target.database).toBe("forge_e2e");
    expect(target.loopbackOnly).toBe(true);
  });

  it("rejects strings that are not MongoDB URIs", () => {
    expect(() => describeDatabaseTarget("postgres://localhost/db")).toThrow();
  });

  it("reads hosts the way the MongoDB driver does, even with an unescaped slash in the password", () => {
    // The driver reads user "localhost", password "pa/ss" and host remote.example.com.
    const target = describeDatabaseTarget("mongodb://localhost:pa/ss@remote.example.com:27017/forge");
    expect(target.hosts).toEqual(["remote.example.com:27017"]);
    expect(target.loopbackOnly).toBe(false);
  });

  it("refuses malformed credentials instead of guessing", () => {
    expect(() => describeDatabaseTarget("mongodb://u:p@localhost@remote.example.com/forge")).toThrow(/malformed/);
  });

  it("refuses a connection string without a host", () => {
    expect(() => describeDatabaseTarget("mongodb:///forge")).toThrow();
  });

  it("handles a user without a password and a missing database", () => {
    expect(describeDatabaseTarget("mongodb://admin@127.0.0.1:27018/forge")).toMatchObject({
      hosts: ["127.0.0.1:27018"],
      database: "forge",
      loopbackOnly: true,
    });
    expect(describeDatabaseTarget("mongodb://localhost:27018")).toMatchObject({ database: null, loopbackOnly: true });
  });
});
