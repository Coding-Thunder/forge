/**
 * Certificate verification wording and formatting (docs/CERTIFICATES.md),
 * shared by the verification page, its metadata and the tests. Isomorphic.
 */

const ISSUE_DATE_FORMAT = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

/** A registry issue date ("2026-12-23") as printed on certificates ("23 December 2026"); a calendar date, so no time-zone shift. */
export function formatIssueDate(isoDate: string): string {
  return ISSUE_DATE_FORMAT.format(new Date(`${isoDate}T00:00:00Z`));
}

export const CERTIFICATE_COPY = {
  verifiedTitle: "Verified",
  verifiedBody: "This certificate is valid in the TelosForge certificate registry.",
  revokedTitle: "Revoked",
  revokedBody: (academyName: string) =>
    `${academyName} has revoked this certificate. It is no longer a valid credential and must not be accepted as proof that the course was completed.`,
  /** Who issues and verifies the credential, on every certificate page. */
  issuerStatement: (academyName: string) =>
    `Issued by ${academyName} as an internal course-completion credential. ${academyName} is the verification authority for this record; no external accreditation is claimed.`,
  accreditation: "None claimed",
  imageUnavailable: "The certificate image is not available right now. The status and details on this page come from the registry and still apply.",
  imageWithheld: "The certificate image is not shown because this credential has been revoked.",
} as const;
