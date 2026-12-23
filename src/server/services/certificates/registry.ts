import "server-only";
import { open } from "node:fs/promises";
import path from "node:path";
import { cache } from "react";
import { z } from "zod";
import { logger } from "@/server/logger";
import { CERTIFICATE_RECORDS } from "./records";
import { CERTIFICATE_STATUSES, type CertificateDTO, type CertificateImage, type CertificateRecord } from "./types";

/**
 * Certificate verification (docs/CERTIFICATES.md). The registry
 * (records.ts) is the only source of truth: a certificate ID in a URL proves
 * nothing until it matches a record exactly, and images are resolved only
 * from records, never from the URL. Lookups are async so the records can move
 * to a database later without changing the callers.
 */

/** "TF-" + programme code (2–4 capital letters) + "-" + four digits, e.g. "TF-DA-0314". */
export const CERTIFICATE_ID_PATTERN = /^TF-[A-Z]{2,4}-\d{4}$/;

/** The verification page of a certificate (printed in its QR code). */
export function certificatePath(certificateId: string): string {
  return `/certificates/verified/${certificateId}`;
}

/** Where a certificate's image must live, relative to public/. */
export function certificateImagePath(certificateId: string): string {
  return `/certificates/${certificateId}.png`;
}

function isCalendarDate(value: string): boolean {
  const [year, month, day] = value.split("-").map(Number);
  if (!year || !month || !day) return false;
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

const text = z.string().trim().min(1).max(160);

const recordSchema = z
  .strictObject({
    certificateId: z.string().regex(CERTIFICATE_ID_PATTERN, "must look like TF-DA-0314"),
    studentName: text,
    academyName: text,
    courseName: text,
    deliveryMode: text,
    issueDate: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, "must be YYYY-MM-DD")
      .refine(isCalendarDate, "must be a real calendar date"),
    credentialType: text,
    certificateImage: z.string(),
    status: z.enum(CERTIFICATE_STATUSES),
  })
  .refine((record) => record.certificateImage === certificateImagePath(record.certificateId), {
    message: "must be /certificates/<certificateId>.png",
    path: ["certificateImage"],
  });

/**
 * Validate registry records and index them by ID. Throws (naming the entry)
 * on an invalid record or a duplicate ID, so a bad registry fails the tests
 * and the server start instead of serving a wrong certificate.
 */
export function parseCertificateRegistry(records: readonly unknown[]): ReadonlyMap<string, CertificateRecord> {
  const registry = new Map<string, CertificateRecord>();
  records.forEach((raw, index) => {
    const parsed = recordSchema.safeParse(raw);
    if (!parsed.success) {
      throw new Error(`Certificate registry entry ${index + 1} is invalid:\n${z.prettifyError(parsed.error)}`);
    }
    const record = Object.freeze({ ...parsed.data });
    if (registry.has(record.certificateId)) {
      throw new Error(`Certificate registry has a duplicate certificate ID: ${record.certificateId}`);
    }
    registry.set(record.certificateId, record);
  });
  return registry;
}

const REGISTRY = parseCertificateRegistry(CERTIFICATE_RECORDS);

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/**
 * Next serves public/ from the server's working directory (the standalone
 * server changes into it). Runtime location: without the ignore hint, file
 * tracing copies the whole project into the standalone build (as in
 * src/server/storage/driver.ts).
 */
const DEFAULT_PUBLIC_DIR = path.join(/* turbopackIgnore: true */ process.cwd(), "public");

/**
 * The image of a registry record: its size from the PNG header (24 bytes;
 * the file itself is served as is), or null when the file is missing or is
 * not a PNG, so the page can say so instead of showing a broken image.
 */
export async function readCertificateImage(src: string, publicDir: string = DEFAULT_PUBLIC_DIR): Promise<CertificateImage | null> {
  const file = path.join(publicDir, src);
  try {
    const handle = await open(file, "r");
    try {
      const { buffer, bytesRead } = await handle.read(Buffer.alloc(24), 0, 24, 0);
      const isPng = bytesRead === 24 && buffer.subarray(0, 8).equals(PNG_SIGNATURE) && buffer.toString("ascii", 12, 16) === "IHDR";
      if (!isPng) {
        logger.warn("certificates.image_not_png", { src });
        return null;
      }
      return { src, fileName: path.posix.basename(src), width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
    } finally {
      await handle.close();
    }
  } catch (error) {
    logger.warn("certificates.image_unavailable", { src, code: (error as NodeJS.ErrnoException).code ?? "unknown" });
    return null;
  }
}

/** Exact lookup in a parsed registry; anything that is not a registered ID is null. */
export async function findCertificate(
  registry: ReadonlyMap<string, CertificateRecord>,
  certificateId: string,
  publicDir: string = DEFAULT_PUBLIC_DIR,
): Promise<CertificateDTO | null> {
  if (!CERTIFICATE_ID_PATTERN.test(certificateId)) return null;
  const record = registry.get(certificateId);
  if (!record) return null;
  return { ...record, image: await readCertificateImage(record.certificateImage, publicDir) };
}

/**
 * The certificate registered under `certificateId`, or null (unknown,
 * malformed or differently cased IDs). Deduplicated per request, so the page
 * and its metadata share one lookup.
 */
export const getCertificate = cache((certificateId: string): Promise<CertificateDTO | null> => findCertificate(REGISTRY, certificateId));
