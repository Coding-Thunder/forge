import "server-only";
import type { BudgetType, CompanySize, ExperienceLevel, JobDuration } from "@/lib/domain/enums";

/**
 * Shape of the per-category writing used by the demo generator. Skill
 * references are taxonomy skill slugs (src/server/taxonomy-data.ts); entries
 * whose skills an admin removed are skipped or filled from the category.
 *
 * Placeholders: {role} {s1} {s2} {s3} (skill names), {years}, {city},
 * {client} (a short description of a past client), {company}, {industry}.
 */

export interface JobTemplate {
  /**
   * Title variants, 10–120 characters. Open jobs of a batch each take one no
   * other open job uses while variants remain, so the busiest templates need
   * the most (about as many as their open jobs in a full seed).
   */
  titles: readonly string[];
  /** Opening paragraphs: what the work is and why. */
  summaries: readonly string[];
  /** "What you'll work on" items. */
  scope: readonly string[];
  deliverables: readonly string[];
  /** "What we're looking for" items. */
  requirements: readonly string[];
  /** Skill slugs, most important first. */
  skills: readonly string[];
  budgetType: BudgetType | "EITHER";
  /** Fixed budget in rupees for an intermediate freelancer and an 11–50 person company. */
  fixed?: readonly [number, number];
  /** Hourly budget in rupees. */
  hourly?: readonly [number, number];
  durations: readonly JobDuration[];
  /** Milestone titles for a fixed-price contract, in order. */
  milestones: readonly string[];
  /** What gets handed over, for messages ("the dashboard", "the first cut"). */
  deliverableNoun: string;
  /** The whole piece of work as a review names it mid-sentence ("the dashboard rebuild"). */
  projectNoun: string;
  /** Only clients of these sizes post it, when its text names a head count ("We have 30 people"). */
  companySizes?: readonly CompanySize[];
}

export interface PortfolioTemplate {
  /** The project's name; also the key of its client list (clients.ts). */
  title: string;
  /**
   * Other names for the same project, so portfolios across the marketplace
   * rarely share a title. "{client}" is the client the description names
   * ("Booking system for {client}"); never at the start of a title.
   */
  titles: readonly string[];
  /** Two to four sentences; {client} is a short client description. */
  description: string;
  skills: readonly string[];
}

export interface CategoryContent {
  slug: string;
  roles: readonly string[];
  /** Headline patterns; filled values must stay within 120 characters. */
  headlines: readonly string[];
  /** First bio paragraph. */
  bioOpeners: readonly string[];
  /** Second bio paragraph: recent work. */
  bioWork: readonly string[];
  /** Hourly rates in rupees by experience level. */
  rates: Record<ExperienceLevel, readonly [number, number]>;
  certifications: readonly { name: string; issuer: string }[];
  degrees: readonly string[];
  /** Related category slugs for secondary skills. */
  related: readonly string[];
  jobs: readonly JobTemplate[];
  portfolio: readonly PortfolioTemplate[];
  /** Questions clients ask about a proposal in this category. */
  clientQuestions: readonly string[];
  /** Freelancer answers that fit those questions (paired by index when possible). */
  freelancerAnswers: readonly string[];
  /** Progress notes a freelancer sends while working. */
  progressNotes: readonly string[];
}

/** Ways of working, shared by every category (third bio paragraph). */
export const BIO_APPROACH: readonly string[] = [
  "I work in small, reviewable steps: a short written plan first, then something you can try early, then regular check-ins until it is done.",
  "Before I start I write down what done looks like, so we agree on scope and there are no surprises at the end.",
  "I keep clients updated without being chased: a short note at the end of each working day, and a call when a decision needs one.",
  "I document what I hand over, so your team can keep using and changing it after the project ends.",
  "I am direct about estimates and trade-offs, and I flag problems the day I find them rather than at the deadline.",
  "I like clear briefs and quick feedback loops, and I am comfortable working with in-house teams or on my own.",
];

/** Last bio sentence by availability. */
export const BIO_AVAILABILITY = {
  AVAILABLE: [
    "I have room for new projects and can usually start within a week.",
    "I am taking on new work and reply to messages within a working day.",
  ],
  LIMITED: [
    "I have limited availability at the moment, so I take on smaller projects or longer timelines.",
    "My calendar is fairly full, but I keep a few hours a week for existing and new clients.",
  ],
  UNAVAILABLE: [
    "I am not taking on new projects right now; feel free to message me about work later in the year.",
    "I am fully booked for the next few weeks, but happy to talk about future projects.",
  ],
} as const;

/**
 * Closing paragraph of a job description. A company speaks as "we" and a
 * person hiring for themselves (a SOLO client) as "I"; each job takes one
 * in its client's voice or one in neither (`inClientVoice`, build/text.ts).
 */
export const JOB_CLOSINGS: readonly string[] = [
  "In your proposal, share one or two similar projects and how you would approach the first week.",
  "Tell us how you would approach this, what you need from us to start, and a realistic timeline.",
  "We would like to start within two weeks. Include your availability and anything you would do differently from this brief.",
  "Short, specific proposals stand out. Tell us what you would do first and what you would need from our side.",
  "We will have a short call with two or three people before deciding. Please mention your preferred working hours.",
  "Please include an estimate and the questions you would want answered before starting.",
  "Tell me how you would approach this, what you need from me to start, and a realistic timeline.",
  "I would like to start within two weeks. Include your availability and anything you would do differently from this brief.",
  "Short, specific proposals stand out. Tell me what you would do first and what you would need from my side.",
  "I will have a short call with two or three applicants before deciding. Please mention your preferred working hours.",
];

/** Sentence added to a job that hires several freelancers ({n} is the number), in the client's voice like the closings. */
export const MULTI_HIRE_LINES: readonly string[] = [
  "We are hiring {n} freelancers for this work, so you will share guidelines and review notes with the others.",
  "There is enough work for {n} people. We will split it by area and keep everyone on the same checklist.",
  "I am hiring {n} freelancers for this work, so you will share guidelines and review notes with the others.",
  "There is enough work for {n} people. I will split it by area and keep everyone on the same checklist.",
];

/** Generic headline patterns when a category has no writing of its own. */
export const GENERIC_HEADLINES: readonly string[] = [
  "{role} focused on {s1} and {s2}",
  "{role}: {s1}, {s2} and {s3}",
  "Experienced {role} for {s1} projects",
];
