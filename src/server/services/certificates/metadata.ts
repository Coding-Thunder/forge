import "server-only";
import type { Metadata } from "next";
import { formatIssueDate } from "@/lib/domain/certificates";
import { buildMetadata } from "@/lib/seo";
import { certificatePath } from "./registry";
import type { CertificateDTO } from "./types";

/** Metadata for an ID that is not in the registry (the page itself answers 404). */
export const CERTIFICATE_NOT_FOUND_METADATA: Metadata = {
  title: "Certificate not found",
  robots: { index: false, follow: false },
};

/**
 * Title, description, canonical URL and Open Graph for a certificate page
 * (§24 "SEO"). A valid certificate shares its own image; a revoked one keeps
 * the site image and is not indexed.
 */
export function certificateMetadata(certificate: CertificateDTO): Metadata {
  const { certificateId, studentName, courseName, academyName, deliveryMode, image } = certificate;
  const issued = formatIssueDate(certificate.issueDate);
  if (certificate.status === "revoked") {
    return buildMetadata({
      title: `Revoked certificate ${certificateId}`,
      description: `Certificate ${certificateId}, issued by ${academyName}, has been revoked and is no longer valid.`,
      path: certificatePath(certificateId),
      noindex: true,
    });
  }
  const base = buildMetadata({
    title: `Certificate ${certificateId}: ${studentName}`,
    description: `${studentName} completed ${courseName} (${deliveryMode.toLowerCase()}) at ${academyName}. Certificate ${certificateId}, issued ${issued}, is valid in the TelosForge certificate registry.`,
    path: certificatePath(certificateId),
  });
  if (!image) return base;
  const alt = `Certificate ${certificateId} awarded to ${studentName}`;
  return {
    ...base,
    openGraph: { ...base.openGraph, images: [{ url: image.src, width: image.width, height: image.height, alt }] },
    twitter: { ...base.twitter, images: [image.src] },
  };
}
