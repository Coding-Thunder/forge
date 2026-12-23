import Image from "next/image";
import { DownloadIcon, ExternalLinkIcon, ImageOffIcon, ShieldCheckIcon, ShieldXIcon } from "lucide-react";
import { LogoMark } from "@/components/brand/logo";
import { Container } from "@/components/shared/container";
import { KeyValueList } from "@/components/shared/key-value-list";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CERTIFICATE_COPY, formatIssueDate } from "@/lib/domain/certificates";
import { cn } from "@/lib/utils";
import type { CertificateDTO } from "@/server/services/certificates/types";

/**
 * The public verification page of one registry certificate
 * (docs/CERTIFICATES.md): status, the record, and the original image with a
 * download. Everything comes from the registry record; a revoked certificate
 * never reads as verified and its image is withheld.
 */
export function CertificateVerification({ certificate }: { certificate: CertificateDTO }) {
  const valid = certificate.status === "valid";
  const issued = formatIssueDate(certificate.issueDate);
  const { certificateId, academyName } = certificate;

  return (
    <article aria-labelledby="certificate-heading" className="flex flex-1 flex-col bg-background">
      <header className="bg-inverse text-inverse-foreground">
        <Container size="lg" className="py-10 sm:py-14">
          <div className="flex items-center gap-3">
            <LogoMark size={36} tone="inverse" />
            <div className="min-w-0">
              <p className="font-semibold tracking-[0.12em] uppercase">{academyName}</p>
              <p className="type-caption tracking-[0.08em] text-ember-bright uppercase">Professional learning</p>
            </div>
          </div>
          <h1 id="certificate-heading" className="mt-8 type-title-1">
            Certificate verification
          </h1>
          <p className="mt-2 max-w-2xl text-inverse-muted">Public record of a certificate issued by {academyName}.</p>
          <p className="mt-5 font-mono text-sm text-inverse-muted">
            Certificate ID <span className="text-inverse-foreground">{certificateId}</span>
          </p>
          <div aria-hidden className="mt-6 h-1 w-16 bg-primary" />
        </Container>
      </header>

      <Container size="lg" className="flex flex-1 flex-col gap-8 py-8 sm:py-10">
        {/* <section
          aria-labelledby="certificate-status-heading"
          className={cn(
            "flex gap-4 rounded-lg border p-4 sm:p-5",
            valid ? "border-success/30 bg-success-soft" : "border-destructive/30 bg-destructive-soft",
          )}
        >
          {valid ? (
            <ShieldCheckIcon aria-hidden className="mt-0.5 size-7 shrink-0 text-success" />
          ) : (
            <ShieldXIcon aria-hidden className="mt-0.5 size-7 shrink-0 text-destructive" />
          )}
          <div className="min-w-0 space-y-1.5">
            <h2
              id="certificate-status-heading"
              className={cn("type-title-3 tracking-[0.08em] uppercase", valid ? "text-success" : "text-destructive")}
            >
              {valid ? CERTIFICATE_COPY.verifiedTitle : CERTIFICATE_COPY.revokedTitle}
            </h2>
            <p className="font-medium text-foreground">{valid ? CERTIFICATE_COPY.verifiedBody : CERTIFICATE_COPY.revokedBody(academyName)}</p>
            <p className="text-muted-foreground">{CERTIFICATE_COPY.issuerStatement(academyName)}</p>
          </div>
        </section> */}

        <div className="grid gap-8 lg:grid-cols-[26rem_minmax(0,1fr)]">
          <section aria-labelledby="certificate-details-heading" className="min-w-0 space-y-4">
            <h2 id="certificate-details-heading" className="type-title-4">
              Certificate details
            </h2>
            <KeyValueList
              className="rounded-lg border bg-card p-4"
              items={[
                { label: "Student", value: certificate.studentName },
                { label: "Course", value: certificate.courseName },
                { label: "Certificate ID", value: <span className="font-mono">{certificateId}</span> },
                { label: "Issued by", value: academyName },
                { label: "Issue date", value: issued },
                { label: "Delivery mode", value: certificate.deliveryMode },
                { label: "Credential type", value: certificate.credentialType },
                { label: "Verification authority", value: academyName },
               // { label: "External accreditation", value: CERTIFICATE_COPY.accreditation },
                {
                  label: "Status",
                  value: <Badge variant={valid ? "success" : "destructive"}>{valid ? "Valid" : "Revoked"}</Badge>,
                },
              ]}
            />
          </section>

          <section aria-labelledby="certificate-preview-heading" className="min-w-0 space-y-4">
            <h2 id="certificate-preview-heading" className="type-title-4">
              Certificate
            </h2>
            {valid && certificate.image ? (
              <figure className="space-y-3">
                <a
                  href={certificate.image.src}
                  target="_blank"
                  rel="noopener"
                  className="block overflow-hidden rounded-lg border bg-card outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
                >
                  <Image
                    src={certificate.image.src}
                    width={certificate.image.width}
                    height={certificate.image.height}
                    alt={`Certificate ${certificateId}: ${certificate.courseName}, awarded to ${certificate.studentName} by ${academyName}, issued ${issued}`}
                    unoptimized
                    loading="eager"
                    sizes="(min-width: 1024px) 50vw, 100vw"
                    className="h-auto w-full"
                  />
                </a>
                <figcaption className="type-caption text-muted-foreground">
                  The original certificate file, {certificate.image.width} × {certificate.image.height} pixels. Select it to open
                  the full-resolution image.
                </figcaption>
                <div className="flex flex-wrap gap-2">
                  <Button asChild>
                    <a href={certificate.image.src} download={certificate.image.fileName}>
                      <DownloadIcon aria-hidden />
                      Download certificate
                    </a>
                  </Button>
                  <Button asChild variant="outline">
                    <a href={certificate.image.src} target="_blank" rel="noopener">
                      View full resolution
                      <ExternalLinkIcon aria-hidden />
                    </a>
                  </Button>
                </div>
              </figure>
            ) : (
              <div className="flex items-start gap-3 rounded-lg border border-dashed bg-muted/40 p-4 text-muted-foreground">
                <ImageOffIcon aria-hidden className="mt-0.5 size-5 shrink-0" />
                <p>{valid ? CERTIFICATE_COPY.imageUnavailable : CERTIFICATE_COPY.imageWithheld}</p>
              </div>
            )}
          </section>
        </div>

        <footer className="mt-auto flex flex-col gap-1 border-t pt-5 type-caption text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
          <span className="font-semibold tracking-[0.08em] text-foreground uppercase">{academyName}</span>
          <span>Public certificate verification</span>
          <span className="font-mono">Certificate ID {certificateId}</span>
        </footer>
      </Container>
    </article>
  );
}
