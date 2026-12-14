import { describe, expect, it, vi } from "vitest";
import { resetEnvCache } from "@/lib/env";
import {
  SecretDecryptionError,
  decryptSecret,
  encryptSecret,
  randomToken,
  sha256Hex,
  signValue,
  verifySignedValue,
} from "@/server/security/crypto";

function withOtherSecret<T>(task: () => T): T {
  vi.stubEnv("BETTER_AUTH_SECRET", "a-completely-different-secret-for-this-test-only");
  resetEnvCache();
  try {
    return task();
  } finally {
    vi.unstubAllEnvs();
    resetEnvCache();
  }
}

describe("signed values", () => {
  it("round-trips and keeps the value readable", () => {
    const signed = signValue("6750a1b2c3d4e5f601234567", "support-view");
    expect(signed).toMatch(/^6750a1b2c3d4e5f601234567\.[A-Za-z0-9_-]{43}$/);
    expect(verifySignedValue(signed, "support-view")).toBe("6750a1b2c3d4e5f601234567");
    expect(verifySignedValue(signValue("a.b.c"))).toBe("a.b.c");
  });

  it("rejects tampering, other purposes and other secrets", () => {
    const signed = signValue("user-1", "support-view");
    const [value, mac] = signed.split(".") as [string, string];
    expect(verifySignedValue(`user-2.${mac}`, "support-view")).toBeNull();
    expect(verifySignedValue(`${value}.${mac.slice(0, -1)}${mac.endsWith("A") ? "B" : "A"}`, "support-view")).toBeNull();
    expect(verifySignedValue(signed, "other-purpose")).toBeNull();
    expect(withOtherSecret(() => verifySignedValue(signed, "support-view"))).toBeNull();
  });

  it("rejects malformed input", () => {
    for (const input of [null, undefined, "", "no-signature", ".signature-only", "value.", "x".repeat(5000)]) {
      expect(verifySignedValue(input)).toBeNull();
    }
  });
});

describe("encrypted secrets", () => {
  it("round-trips with a fresh IV every time", () => {
    const first = encryptSecret("UPI: priya@okaxis");
    const second = encryptSecret("UPI: priya@okaxis");
    expect(first).toMatch(/^v1\.[A-Za-z0-9_-]{16}\.[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]+$/);
    expect(first).not.toBe(second);
    expect(first).not.toContain("priya");
    expect(decryptSecret(first)).toBe("UPI: priya@okaxis");
    expect(decryptSecret(encryptSecret(""))).toBe("");
    expect(decryptSecret(encryptSecret("नमस्ते ₹500"))).toBe("नमस्ते ₹500");
  });

  it("fails loudly on altered data or a different secret", () => {
    const payload = encryptSecret("account 1234567890");
    const parts = payload.split(".");
    const data = Buffer.from(parts[3] ?? "", "base64url");
    data[0] = (data[0] ?? 0) ^ 0xff;
    const altered = [parts[0], parts[1], parts[2], data.toString("base64url")].join(".");
    expect(() => decryptSecret(altered)).toThrow(SecretDecryptionError);
    expect(() => decryptSecret(payload.replace(/^v1\./, "v2."))).toThrow(SecretDecryptionError);
    expect(() => decryptSecret("v1.short.tag.data")).toThrow(SecretDecryptionError);
    expect(() => decryptSecret("not encrypted")).toThrow(SecretDecryptionError);
    expect(() => withOtherSecret(() => decryptSecret(payload))).toThrow(SecretDecryptionError);
  });
});

describe("hashes and tokens", () => {
  it("computes SHA-256 in hex", () => {
    expect(sha256Hex("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
    expect(sha256Hex(new TextEncoder().encode("abc"))).toBe(sha256Hex("abc"));
  });

  it("creates random URL-safe tokens", () => {
    const tokens = new Set(Array.from({ length: 50 }, () => randomToken()));
    expect(tokens.size).toBe(50);
    for (const token of tokens) expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(randomToken(16)).toMatch(/^[A-Za-z0-9_-]{22}$/);
  });
});
