import "server-only";
import { createCipheriv, createDecipheriv, createHash, createHmac, hkdfSync, randomBytes, timingSafeEqual } from "node:crypto";
import { env } from "@/lib/env";

/**
 * Small cryptographic helpers built on node:crypto and BETTER_AUTH_SECRET.
 *
 * - `signValue` / `verifySignedValue`: HMAC-SHA256 signatures for values the
 *   server hands out and must recognise later (the support-view cookie). The
 *   `purpose` is part of the signed message, so a signature made for one
 *   purpose never verifies for another.
 * - `encryptSecret` / `decryptSecret`: AES-256-GCM (authenticated) with a key
 *   derived from BETTER_AUTH_SECRET through HKDF-SHA256. Used for data that
 *   must be readable again later, such as payout details. Tampering or a
 *   different secret makes decryption fail loudly.
 *
 * Rotating BETTER_AUTH_SECRET invalidates every signature and makes existing
 * encrypted values unreadable; plan a re-encryption before rotating.
 */

const SIGNATURE_CONTEXT = "forge:signed-value:v1";
const ENCRYPTION_SALT = "forge:encryption-salt:v1";
const ENCRYPTION_INFO = "forge:encrypt-secret:aes-256-gcm:v1";
const ENCRYPTION_VERSION = "v1";
const IV_BYTES = 12;
const TAG_BYTES = 16;

function signature(value: string, purpose: string): string {
  return createHmac("sha256", env().BETTER_AUTH_SECRET)
    .update(`${SIGNATURE_CONTEXT}:${purpose}:${value}`)
    .digest("base64url");
}

/** Returns `<value>.<signature>`. The value must not be secret: it stays readable. */
export function signValue(value: string, purpose = "default"): string {
  return `${value}.${signature(value, purpose)}`;
}

/** Returns the original value when the signature is valid, otherwise null. */
export function verifySignedValue(signed: string | null | undefined, purpose = "default"): string | null {
  if (typeof signed !== "string" || signed.length === 0 || signed.length > 4096) return null;
  const separator = signed.lastIndexOf(".");
  if (separator <= 0 || separator === signed.length - 1) return null;
  const value = signed.slice(0, separator);
  const provided = Buffer.from(signed.slice(separator + 1), "utf8");
  const expected = Buffer.from(signature(value, purpose), "utf8");
  if (provided.length !== expected.length) return null;
  return timingSafeEqual(provided, expected) ? value : null;
}

function encryptionKey(): Buffer {
  return Buffer.from(hkdfSync("sha256", env().BETTER_AUTH_SECRET, ENCRYPTION_SALT, ENCRYPTION_INFO, 32));
}

/** Encrypts UTF-8 text. Output: `v1.<iv>.<tag>.<ciphertext>` (base64url parts). */
export function encryptSecret(plaintext: string): string {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [ENCRYPTION_VERSION, iv.toString("base64url"), tag.toString("base64url"), ciphertext.toString("base64url")].join(".");
}

export class SecretDecryptionError extends Error {
  constructor() {
    super("The encrypted value could not be decrypted: it was altered or encrypted with a different secret.");
    this.name = "SecretDecryptionError";
  }
}

/** Decrypts a value produced by `encryptSecret`. Throws SecretDecryptionError on any problem. */
export function decryptSecret(payload: string): string {
  const parts = typeof payload === "string" ? payload.split(".") : [];
  if (parts.length !== 4 || parts[0] !== ENCRYPTION_VERSION) throw new SecretDecryptionError();
  const [, ivPart, tagPart, dataPart] = parts as [string, string, string, string];
  const iv = Buffer.from(ivPart, "base64url");
  const tag = Buffer.from(tagPart, "base64url");
  const data = Buffer.from(dataPart, "base64url");
  if (iv.length !== IV_BYTES || tag.length !== TAG_BYTES) throw new SecretDecryptionError();
  try {
    const decipher = createDecipheriv("aes-256-gcm", encryptionKey(), iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8");
  } catch (error) {
    throw Object.assign(new SecretDecryptionError(), { cause: error });
  }
}

/** Hex SHA-256 digest (for example a webhook payload hash). */
export function sha256Hex(input: string | Uint8Array): string {
  return createHash("sha256").update(input).digest("hex");
}

/** Cryptographically random token, base64url-encoded. */
export function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString("base64url");
}
