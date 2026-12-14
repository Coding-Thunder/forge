/**
 * Field limits shared by the Mongoose schemas (second line of defence) and the
 * Zod schemas used by forms and server actions (first line), so the two never
 * disagree. Lengths are in characters; counts are array sizes. Money limits
 * live in src/lib/money.ts. Isomorphic: safe to import from client components.
 */

export const LIMITS = {
  url: { max: 2048 },
  email: { max: 254 },
  personName: { max: 120 },
  location: { cityMax: 80, countryMax: 80 },

  freelancerProfile: {
    headlineMax: 120,
    bioMax: 5000,
    skillsMax: 20,
    yearsExperienceMax: 60,
    languagesMax: 10,
    languageNameMax: 60,
    educationMax: 10,
    schoolMax: 120,
    degreeMax: 120,
    certificationsMax: 20,
    certificationNameMax: 120,
    issuerMax: 120,
    /** Calendar years used by education and certifications. */
    yearMin: 1950,
    yearMax: 2100,
  },
  clientProfile: {
    companyNameMax: 120,
    industryMax: 80,
    descriptionMax: 2000,
    preferredCategoriesMax: 10,
  },

  category: { nameMax: 80, slugMax: 100, descriptionMax: 500, iconMax: 64 },
  skill: { nameMax: 80, slugMax: 100 },

  job: {
    titleMin: 10,
    titleMax: 120,
    slugMax: 160,
    descriptionMin: 50,
    descriptionMax: 10_000,
    skillsMin: 1,
    skillsMax: 15,
    freelancersNeededMin: 1,
    freelancersNeededMax: 50,
    attachmentsMax: 5,
    moderationReasonMax: 500,
  },
  proposal: {
    coverLetterMin: 100,
    coverLetterMax: 5000,
    deliveryDaysMin: 1,
    deliveryDaysMax: 365,
    portfolioRefsMax: 5,
    attachmentsMax: 5,
    clientNoteMax: 2000,
  },
  invitation: { messageMax: 2000 },

  contract: { titleMax: 120, termsMax: 10_000, cancellationReasonMax: 1000, statusNoteMax: 500 },
  milestone: {
    titleMax: 120,
    descriptionMax: 2000,
    submissionNoteMax: 5000,
    submissionLinksMax: 10,
    submissionFilesMax: 10,
    revisionNoteMax: 2000,
    feedbackMax: 2000,
    paymentReferenceMax: 200,
  },
  review: { ratingMin: 1, ratingMax: 5, commentMax: 2000 },
  portfolio: { titleMax: 120, descriptionMax: 5000, skillsMax: 15, imagesMax: 6 },
  dispute: { descriptionMax: 5000, evidenceMax: 10, noteMax: 2000, resolutionNoteMax: 2000 },
  report: { targetIdMax: 64, detailsMax: 2000, resolutionNoteMax: 1000 },

  conversation: { participants: 2, participantKeyMax: 200, previewMax: 140 },
  message: { bodyMax: 5000, attachmentsMax: 5 },

  transaction: { providerIdMax: 64, failureReasonMax: 500, notesMax: 1000 },
  invoice: { lineItemsMax: 20, lineItemDescriptionMax: 200, taxLabelMax: 40, addressMax: 500, gstinLength: 15 },
  withdrawal: { payoutDetailsMaskedMax: 120, payoutDetailsEncryptedMax: 4096, referenceMax: 200, rejectionReasonMax: 500 },
  webhookEvent: { eventIdMax: 128, eventMax: 100, payloadHashMax: 128, errorMax: 1000 },

  announcement: { titleMax: 120, bodyMax: 1000 },
  demo: { batchIdMax: 64, errorMax: 2000 },
  contact: { nameMax: 120, messageMax: 5000, ipMax: 64 },
  settings: { sellerNameMax: 120, sellerAddressMax: 500 },
} as const;

/** Indian GSTIN: 2-digit state code, PAN, entity number, "Z", checksum. */
export const GSTIN_PATTERN = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
