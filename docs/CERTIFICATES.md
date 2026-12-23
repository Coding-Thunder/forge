# Certificate verification

TelosForge Academy publishes a verification page for each certificate it issues. The QR code printed on a certificate opens that page:

```
https://telosforge.in/certificates/verified/<certificateId>
```

TelosForge Academy issues these internal course-completion credentials and is their verification authority. The page says so on every certificate, and it claims no external accreditation, university affiliation or government recognition. Keep it that way.

## How it works

| Part | Location |
| --- | --- |
| Registry (the records; the only file to edit) | `src/server/services/certificates/records.ts` |
| Validation and lookup | `src/server/services/certificates/registry.ts` |
| Page metadata (title, description, canonical URL, Open Graph) | `src/server/services/certificates/metadata.ts` |
| Page | `src/app/certificates/verified/[certificateId]/page.tsx` |
| Layout (public header and footer) | `src/app/certificates/layout.tsx` |
| Page content | `src/components/certificates/certificate-verification.tsx` |
| Wording and date format | `src/lib/domain/certificates.ts` |
| Images | `public/certificates/<certificateId>.png`, served as `https://telosforge.in/certificates/<certificateId>.png` |

- The registry is the source of truth. A certificate ID in a URL proves nothing until it matches a record exactly (same case). Unknown, malformed and differently cased IDs answer 404.
- The image path comes only from the record, never from the URL, and must be `/certificates/<certificateId>.png`.
- The page shows the PNG as it is: no resizing, cropping or re-encoding, so the QR code stays readable. Its size is read from the file's header. When the file is missing, the page still shows the status and the details and says the image is not available.
- Status is `valid` or `revoked`. A revoked certificate reads "Revoked", says it is no longer a valid credential, withholds the image and the download, and is not indexed by search engines.
- The route sits outside the `(public)` route group because that group's `loading.tsx` starts streaming before the page runs, which would turn a 404 into a 200. Do not add a `loading.tsx` under `src/app/certificates`.
- Certificate pages are public (`ROUTE_ACCESS` in `src/server/access/policy.ts`) and are not listed in the sitemap.

## Record fields

| Field | Rule |
| --- | --- |
| `certificateId` | `TF-` + programme code (2 to 4 capital letters) + `-` + four digits, for example `TF-DA-0314`. Unique. Never reused. |
| `studentName`, `academyName`, `courseName`, `deliveryMode`, `credentialType` | Exactly as printed on the certificate (1 to 160 characters). |
| `issueDate` | `YYYY-MM-DD`, a real calendar date. Shown as "23 December 2026". |
| `certificateImage` | `/certificates/<certificateId>.png` |
| `status` | `valid` or `revoked` |

The registry is checked when the server loads it and by `tests/unit/certificates/registry.test.ts`. A duplicate ID or an invalid record stops the tests and the page with an error that names the entry, so a mistake never shows the wrong certificate.

## Publish a certificate

1. Put the certificate's PNG at `public/certificates/<certificateId>.png`. Its QR code must point to `https://telosforge.in/certificates/verified/<certificateId>`.
2. Add one record to `CERTIFICATE_RECORDS` in `src/server/services/certificates/records.ts`.
3. Run `pnpm vitest run tests/unit/certificates`, then deploy. The page is live at its URL with no other change.

## Revoke a certificate

Set the record's `status` to `"revoked"` and deploy. Do not delete the record: the URL must keep answering that the certificate was revoked.
