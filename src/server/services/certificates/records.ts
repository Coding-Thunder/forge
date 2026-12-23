import "server-only";
import type { CertificateRecord } from "./types";

/**
 * The TelosForge Academy certificate registry: the source of truth for
 * https://telosforge.in/certificates/verified/<certificateId>
 * (docs/CERTIFICATES.md). TelosForge Academy issues these internal
 * course-completion credentials and is their verification authority; no
 * external accreditation is claimed.
 *
 * To publish a certificate: put its PNG at public/certificates/<certificateId>.png
 * and add one record below. To revoke one, set its status to "revoked"; never
 * delete a record or reuse an ID. Every record is checked when the registry
 * loads and by tests/unit/certificates/registry.test.ts: unique IDs, the ID
 * format, a real calendar date, and an image path that matches the ID.
 */
export const CERTIFICATE_RECORDS: readonly CertificateRecord[] = [
  {
    certificateId: "TF-DA-0314",
    studentName: "Vinay Maheshwari",
    academyName: "TelosForge Academy",
    courseName: "Professional Certification in Data Analytics",
    deliveryMode: "On-site",
    issueDate: "2026-12-23",
    credentialType: "Internal Course Completion Certificate",
    certificateImage: "/certificates/TF-DA-0314.png",
    status: "valid",
  },
];
