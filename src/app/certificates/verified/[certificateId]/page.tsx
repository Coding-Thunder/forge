import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { CertificateVerification } from "@/components/certificates/certificate-verification";
import { CERTIFICATE_NOT_FOUND_METADATA, certificateMetadata } from "@/server/services/certificates/metadata";
import { getCertificate } from "@/server/services/certificates/registry";

type Props = PageProps<"/certificates/verified/[certificateId]">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { certificateId } = await params;
  const certificate = await getCertificate(certificateId);
  return certificate ? certificateMetadata(certificate) : CERTIFICATE_NOT_FOUND_METADATA;
}

/**
 * Public certificate verification (public, §24, docs/CERTIFICATES.md): the
 * URL printed in each certificate's QR code. Only an exact registry ID shows
 * a certificate; anything else is a 404.
 */
export default async function CertificateVerificationPage({ params }: Props) {
  const { certificateId } = await params;
  const certificate = await getCertificate(certificateId);
  if (!certificate) notFound();
  return <CertificateVerification certificate={certificate} />;
}
