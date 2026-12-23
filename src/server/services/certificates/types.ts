/**
 * Certificate registry types (docs/CERTIFICATES.md). A record holds what the
 * printed certificate shows plus its status; nothing private is stored.
 */

export const CERTIFICATE_STATUSES = ["valid", "revoked"] as const;
export type CertificateStatus = (typeof CERTIFICATE_STATUSES)[number];

/** One issued certificate, as kept in the registry (src/server/services/certificates/records.ts). */
export interface CertificateRecord {
  /** "TF-<PROGRAMME>-<NNNN>", for example "TF-DA-0314"; unique, and the last segment of the verification URL. */
  certificateId: string;
  studentName: string;
  /** The issuer, which is also the verification authority. */
  academyName: string;
  courseName: string;
  deliveryMode: string;
  /** Calendar date of issue, "YYYY-MM-DD". */
  issueDate: string;
  credentialType: string;
  /** Always "/certificates/<certificateId>.png", served from public/certificates/. */
  certificateImage: string;
  status: CertificateStatus;
}

/** The certificate image as found on disk: the original file, never resized or re-encoded. */
export interface CertificateImage {
  /** Public URL path, "/certificates/<certificateId>.png". */
  src: string;
  /** "<certificateId>.png", the download file name. */
  fileName: string;
  width: number;
  height: number;
}

/** What the verification page shows: the record, and its image when the file is present. */
export interface CertificateDTO extends CertificateRecord {
  image: CertificateImage | null;
}
