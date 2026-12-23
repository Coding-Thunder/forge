import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import CertificateVerificationPage, { generateMetadata } from "@/app/certificates/verified/[certificateId]/page";
import { CertificateVerification } from "@/components/certificates/certificate-verification";
import { CERTIFICATE_COPY, formatIssueDate } from "@/lib/domain/certificates";
import { certificateMetadata } from "@/server/services/certificates/metadata";
import { getCertificate } from "@/server/services/certificates/registry";
import type { CertificateDTO } from "@/server/services/certificates/types";
import { expectNotFound } from "../../helpers/next";

/**
 * The public verification page (docs/CERTIFICATES.md): what a person who
 * scans the QR code of TF-DA-0314 sees, the revoked and missing-image states,
 * 404 for anything that is not a registered ID, and the page metadata.
 */

type PageInput = Parameters<typeof CertificateVerificationPage>[0];
const input = (certificateId: string) => ({ params: Promise.resolve({ certificateId }), searchParams: Promise.resolve({}) }) as PageInput;

async function registered(): Promise<CertificateDTO> {
  const certificate = await getCertificate("TF-DA-0314");
  if (!certificate) throw new Error("TF-DA-0314 is not in the registry");
  return certificate;
}

const render = (certificate: CertificateDTO) => renderToStaticMarkup(createElement(CertificateVerification, { certificate }));
const decode = (html: string) => html.replaceAll("&#x27;", "'").replaceAll("&amp;", "&").replaceAll("&quot;", '"');

describe("certificate verification page", () => {
  it("shows TF-DA-0314 as verified, with the record, the issuer statement and the original image", async () => {
    const html = decode(renderToStaticMarkup(await CertificateVerificationPage(input("TF-DA-0314"))));
    for (const text of [
      CERTIFICATE_COPY.verifiedTitle,
      CERTIFICATE_COPY.verifiedBody,
      CERTIFICATE_COPY.issuerStatement("TelosForge Academy"),
      "Certificate verification",
      "Vinay Maheshwari",
      "Professional Certification in Data Analytics",
      "TF-DA-0314",
      "TelosForge Academy",
      "23 December 2026",
      "On-site",
      "Internal Course Completion Certificate",
      "Verification authority",
      "None claimed",
      "Public certificate verification",
    ]) {
      expect(html, text).toContain(text);
    }
    expect(html).not.toContain(CERTIFICATE_COPY.revokedTitle);
    expect(html).not.toContain("TF-DA-0001");
    // The original file, at its own size, never through the image optimizer.
    expect(html).toMatch(/<img[^>]+src="\/certificates\/TF-DA-0314\.png"/);
    expect(html).toMatch(/<img[^>]+width="2048"[^>]+height="1447"|<img[^>]+height="1447"[^>]+width="2048"/);
    expect(html).not.toContain("/_next/image");
    expect(html).toMatch(/<img[^>]+alt="Certificate TF-DA-0314: Professional Certification in Data Analytics, awarded to Vinay Maheshwari by TelosForge Academy, issued 23 December 2026"/);
    expect(html).toContain('href="/certificates/TF-DA-0314.png" download="TF-DA-0314.png"');
    expect(html).toContain("Download certificate");
    expect(html).toContain("View full resolution");
    // One page title, then section headings.
    expect(html.match(/<h1[\s>]/g)).toHaveLength(1);
    expect(html.match(/<h2[\s>]/g)?.length).toBe(3);
  });

  it("shows a revoked certificate as revoked, never verified, and withholds the image and the download", async () => {
    const html = decode(render({ ...(await registered()), status: "revoked" }));
    expect(html).toContain(CERTIFICATE_COPY.revokedTitle);
    expect(html).toContain(CERTIFICATE_COPY.revokedBody("TelosForge Academy"));
    expect(html).toContain(CERTIFICATE_COPY.imageWithheld);
    expect(html).not.toContain(CERTIFICATE_COPY.verifiedTitle);
    expect(html).not.toContain(CERTIFICATE_COPY.verifiedBody);
    expect(html).not.toContain("<img");
    expect(html).not.toContain("download=");
  });

  it("still answers with the record when the image file is missing", async () => {
    const html = decode(render({ ...(await registered()), image: null }));
    expect(html).toContain(CERTIFICATE_COPY.verifiedTitle);
    expect(html).toContain(CERTIFICATE_COPY.imageUnavailable);
    expect(html).not.toContain("<img");
    expect(html).not.toContain("download=");
  });

  it.each(["TF-DA-0001", "TF-DA-0315", "tf-da-0314", "TF-DA-0314.png", "../TF-DA-0314"])("is a 404 for %j", async (certificateId) => {
    await expectNotFound(CertificateVerificationPage(input(certificateId)));
  });
});

describe("certificate page metadata", () => {
  it("gives TF-DA-0314 its own title, description, canonical URL and Open Graph image", async () => {
    const metadata = await generateMetadata(input("TF-DA-0314"));
    expect(metadata.title).toBe("Certificate TF-DA-0314: Vinay Maheshwari");
    expect(metadata.description).toContain("Vinay Maheshwari completed Professional Certification in Data Analytics (on-site) at TelosForge Academy");
    expect(metadata.description).toContain(formatIssueDate("2026-12-23"));
    expect(metadata.alternates?.canonical).toBe("/certificates/verified/TF-DA-0314");
    expect(metadata.openGraph).toMatchObject({
      url: "/certificates/verified/TF-DA-0314",
      images: [{ url: "/certificates/TF-DA-0314.png", width: 2048, height: 1447 }],
    });
    expect(metadata.twitter).toMatchObject({ images: ["/certificates/TF-DA-0314.png"] });
    expect(metadata.robots).toBeUndefined();
  });

  it("keeps unknown and revoked certificates out of search results", async () => {
    expect((await generateMetadata(input("TF-DA-0001"))).robots).toEqual({ index: false, follow: false });
    const revoked = certificateMetadata({ ...(await registered()), status: "revoked" });
    expect(revoked.title).toBe("Revoked certificate TF-DA-0314");
    expect(revoked.robots).toEqual({ index: false, follow: false });
    expect(JSON.stringify(revoked.openGraph)).not.toContain("/certificates/TF-DA-0314.png");
  });
});
