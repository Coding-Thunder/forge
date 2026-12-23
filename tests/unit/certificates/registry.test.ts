import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { CERTIFICATE_RECORDS } from "@/server/services/certificates/records";
import {
  CERTIFICATE_ID_PATTERN,
  certificateImagePath,
  certificatePath,
  findCertificate,
  getCertificate,
  parseCertificateRegistry,
  readCertificateImage,
} from "@/server/services/certificates/registry";

/**
 * The certificate registry (docs/CERTIFICATES.md): the registry is the only
 * source of truth, IDs match exactly, images come only from records, and a
 * bad registry fails loudly instead of serving a wrong certificate.
 */

/** A valid record for parser tests (fixture values, not a real certificate). */
function fixture(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    certificateId: "TF-XX-0001",
    studentName: "Fixture Student",
    academyName: "Fixture Academy",
    courseName: "Fixture Course",
    deliveryMode: "Online",
    issueDate: "2026-01-31",
    credentialType: "Fixture Credential",
    certificateImage: "/certificates/TF-XX-0001.png",
    status: "valid",
    ...overrides,
  };
}

const tempDirs: string[] = [];
function tempPublicDir(): string {
  const dir = mkdtempSync(path.join(os.tmpdir(), "forge-certificates-"));
  tempDirs.push(dir);
  mkdirSync(path.join(dir, "certificates"));
  return dir;
}
afterAll(() => {
  for (const dir of tempDirs) rmSync(dir, { recursive: true, force: true });
});

describe("the TelosForge certificate registry", () => {
  it("registers TF-DA-0314 exactly as printed on the certificate", async () => {
    const certificate = await getCertificate("TF-DA-0314");
    expect(certificate).toMatchObject({
      certificateId: "TF-DA-0314",
      studentName: "Vinay Maheshwari",
      academyName: "TelosForge Academy",
      courseName: "Professional Certification in Data Analytics",
      deliveryMode: "On-site",
      issueDate: "2026-12-23",
      credentialType: "Internal Course Completion Certificate",
      certificateImage: "/certificates/TF-DA-0314.png",
      status: "valid",
    });
    // The original PNG in public/certificates, read from its header (not resized).
    expect(certificate?.image).toEqual({ src: "/certificates/TF-DA-0314.png", fileName: "TF-DA-0314.png", width: 2048, height: 1447 });
    expect(certificatePath("TF-DA-0314")).toBe("/certificates/verified/TF-DA-0314");
  });

  it("does not register the superseded ID TF-DA-0001", async () => {
    expect(await getCertificate("TF-DA-0001")).toBeNull();
    expect(CERTIFICATE_RECORDS.some((record) => record.certificateId === "TF-DA-0001" || record.certificateImage.includes("0001"))).toBe(false);
  });

  it("parses: unique IDs, valid records, and an image file for every certificate", async () => {
    const registry = parseCertificateRegistry(CERTIFICATE_RECORDS);
    expect(registry.size).toBe(CERTIFICATE_RECORDS.length);
    for (const certificateId of registry.keys()) {
      expect(certificateId).toMatch(CERTIFICATE_ID_PATTERN);
      expect((await getCertificate(certificateId))?.image, `public${certificateImagePath(certificateId)} is missing`).not.toBeNull();
    }
  });

  it.each(["tf-da-0314", "TF-da-0314", "TF-DA-314", "TF-DA-03140", " TF-DA-0314", "TF-DA-0314 ", "TF-DA-0314.png", "../TF-DA-0314", "TF-DA-0314/..", "TF-DA-0315", "TF-DA-9999", "", "%54F-DA-0314"])(
    "answers no certificate for %j",
    async (certificateId) => {
      expect(await getCertificate(certificateId)).toBeNull();
    },
  );
});

describe("parseCertificateRegistry", () => {
  it("accepts a valid record and freezes it", () => {
    const registry = parseCertificateRegistry([fixture()]);
    expect(Object.isFrozen(registry.get("TF-XX-0001"))).toBe(true);
  });

  it("refuses a duplicate certificate ID", () => {
    expect(() => parseCertificateRegistry([fixture(), fixture({ studentName: "Someone Else" })])).toThrow(
      "duplicate certificate ID: TF-XX-0001",
    );
  });

  it.each([
    ["a malformed ID", { certificateId: "TF-0001", certificateImage: "/certificates/TF-0001.png" }, "certificateId"],
    ["a lower-case ID", { certificateId: "tf-xx-0001", certificateImage: "/certificates/tf-xx-0001.png" }, "certificateId"],
    ["an image that belongs to another ID", { certificateImage: "/certificates/TF-XX-0002.png" }, "certificateImage"],
    ["an image outside public/certificates", { certificateImage: "/../../.env" }, "certificateImage"],
    ["a remote image", { certificateImage: "https://example.test/TF-XX-0001.png" }, "certificateImage"],
    ["an unknown status", { status: "pending" }, "status"],
    ["an impossible date", { issueDate: "2026-02-30" }, "issueDate"],
    ["a date in another format", { issueDate: "31-01-2026" }, "issueDate"],
    ["an empty name", { studentName: "  " }, "studentName"],
    ["a missing field", { courseName: undefined }, "courseName"],
    ["an extra field", { grade: "A" }, "grade"],
  ])("refuses %s, naming the entry and the field", (_label, overrides, field) => {
    expect(() => parseCertificateRegistry([fixture(overrides)])).toThrow(/Certificate registry entry 1 is invalid/);
    expect(() => parseCertificateRegistry([fixture(overrides)])).toThrow(new RegExp(field));
  });
});

describe("certificate images", () => {
  it("reads the size of the original PNG without changing it", async () => {
    const publicDir = tempPublicDir();
    copyFileSync(path.join(process.cwd(), "public/certificates/TF-DA-0314.png"), path.join(publicDir, "certificates/TF-XX-0001.png"));
    expect(await readCertificateImage("/certificates/TF-XX-0001.png", publicDir)).toEqual({
      src: "/certificates/TF-XX-0001.png",
      fileName: "TF-XX-0001.png",
      width: 2048,
      height: 1447,
    });
  });

  it("answers null for a missing file or a file that is not a PNG, and the record still resolves", async () => {
    const publicDir = tempPublicDir();
    writeFileSync(path.join(publicDir, "certificates/TF-XX-0002.png"), "not an image");
    expect(await readCertificateImage("/certificates/TF-XX-0001.png", publicDir)).toBeNull();
    expect(await readCertificateImage("/certificates/TF-XX-0002.png", publicDir)).toBeNull();

    const registry = parseCertificateRegistry([fixture()]);
    expect(await findCertificate(registry, "TF-XX-0001", publicDir)).toMatchObject({ certificateId: "TF-XX-0001", image: null });
  });

  it("keeps a revoked record revoked", async () => {
    const registry = parseCertificateRegistry([fixture({ status: "revoked" })]);
    expect(await findCertificate(registry, "TF-XX-0001", tempPublicDir())).toMatchObject({ status: "revoked" });
  });
});
