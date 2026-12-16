import type { SampleShare } from "@/server/services/public/sample-disclosure";

/**
 * How seeded samples are named and explained to members and visitors
 * (docs/ARCHITECTURE.md §17, owner decision 2026-12-15). Isomorphic: the
 * site notice, the marketplace cards and pages, the dashboards of sample
 * accounts and the notes before checkout all take their wording from here.
 * The user-facing name is always "sample".
 *
 * Two rules decide where each piece goes:
 * - The per-item label (`SampleBadge` with these labels) follows the record's
 *   own `isDemo`, so it shows whatever the disclosure setting says.
 * - The site notice and the pre-purchase note follow `getSampleDisclosure()`:
 *   "most" or "some" by the current share of samples, nothing while the
 *   disclosures are off.
 */

/** The per-item label and its variants. */
export const SAMPLE_LABEL = "Sample";
export const SAMPLE_LISTING = "Sample listing";
export const SAMPLE_PROFILE = "Sample profile";
export const SAMPLE_CLIENT = "Sample client";
export const SAMPLE_REVIEW = "Sample review";

/** The label's tooltip. */
export const SAMPLE_TOOLTIP = "A sample that shows how FORGE works. Not a real person, job or transaction.";

/** Anchor of the /about section that explains sample content; the site notice links to it. */
export const SAMPLE_CONTENT_ANCHOR = "sample-content";

/** The site notice on every page, before its "Learn more" link. */
export const SAMPLE_SITE_NOTICE: Record<SampleShare, string> = {
  most: "Most profiles and jobs on FORGE are samples that show how it works. They're marked “Sample” and can't be applied to, hired, messaged or paid.",
  some: "Some profiles and jobs on FORGE are samples that show how it works. They're marked “Sample” and can't be applied to, hired, messaged or paid.",
};

/** A titled note: an alert's title and its text. */
export interface SampleNotice {
  title: string;
  body: string;
}

const MARKETPLACE_NOTICES: Record<SampleShare, SampleNotice> = {
  most: {
    title: "Most listings are samples right now",
    body: "Most jobs and freelancer profiles you can browse on FORGE are samples that show how the marketplace works. They are marked “Sample”, and members can't apply to, hire, message, invite or pay them. A membership is for working with real members, and there are still few real listings while FORGE is new.",
  },
  some: {
    title: "Some listings are samples",
    body: "Some jobs and freelancer profiles on FORGE are samples that show how the marketplace works. They are marked “Sample”, and members can't apply to, hire, message, invite or pay them. A membership is for working with real members.",
  },
};

/**
 * The note before every purchase (/pricing, the checkout panel and the setup
 * wizard's membership step), so nobody pays expecting samples to be real
 * opportunities.
 */
export function sampleMarketplaceNotice(share: SampleShare): SampleNotice {
  return MARKETPLACE_NOTICES[share];
}

/** In place of an action a real account can't take on a sample (§17). */
export const SAMPLE_JOB_NOTE = "This is a sample listing that shows how FORGE works, so it can't receive proposals.";
export const SAMPLE_PROFILE_NOTE = "This is a sample profile that shows how FORGE works, so it can't be messaged or invited.";

/** In place of an action a sample account can't take on a real record. */
export const SAMPLE_ACCOUNT_JOB_NOTE = "Sample accounts can only apply to sample listings.";
export const SAMPLE_ACCOUNT_PROFILE_NOTE = "Sample accounts can only contact sample profiles.";

/**
 * A real freelancer's empty best matches and recommended jobs while sample
 * jobs are listed (`hasListedSampleJobs()`). Matches come from the viewer's
 * own realm only (§17), so they leave out sample jobs that ask for the same
 * skills; the empty state says so and points to Most recent.
 */
export const SAMPLE_NO_MATCHES: SampleNotice = {
  title: "No real jobs match your skills yet",
  body: "Real jobs that match your skills appear here as clients post them. Until then you can browse sample listings, marked “Sample”, under Most recent.",
};

/** The same for a profile without skills or a primary category, whose best matches are the newest real jobs. */
export const SAMPLE_NO_REAL_JOBS: SampleNotice = {
  title: "No real jobs yet",
  body: "Real jobs appear here as clients post them. Until then you can browse sample listings, marked “Sample”, under Most recent.",
};

/** A sample profile's empty review list: a sample is never hired, so no review will come. */
export const SAMPLE_PROFILE_NO_REVIEWS = "This sample profile has no sample reviews.";

/** Under a sample account's money: none of its amounts were earned or paid (§17). */
export const SAMPLE_AMOUNTS_NOTE = "Sample amounts. No money moved.";

/** What the membership card and the sidebar say about a sample account (§18). */
export const SAMPLE_ACCOUNT_MEMBERSHIP = {
  title: "Sample account",
  detail: "A sample account that shows how FORGE works. It can only use samples and never takes payments.",
} as const;
