import "server-only";
import type { BudgetType } from "@/lib/domain/enums";
import type { Random } from "../random";

/**
 * Contract writing: terms, milestone descriptions, submission and review
 * notes, cancellation and decline reasons, and the references clients give
 * when they record an off-platform payment.
 */

export interface TermsInput {
  budgetType: BudgetType;
  scope: readonly string[];
  deliverables: readonly string[];
  milestoneCount: number;
}

const REVIEW_LINES = [
  "The client reviews each submitted milestone within five working days and either approves it or explains what needs to change.",
  "Each milestone is reviewed within a week of submission. Feedback is collected in one message so changes can be made in one pass.",
  "Milestones are submitted with a short note on what changed. The client approves them or asks for changes within five working days.",
];

const PAYMENT_LINES = [
  "Approved milestones are paid directly between the client and the freelancer, outside FORGE, within seven days of approval.",
  "Payment for each approved milestone is settled directly between the two parties by bank transfer or UPI.",
];

const HOURLY_LINES = [
  "Hours are logged weekly in a shared sheet with a one-line description of the work. Each billing period is a milestone.",
  "The freelancer shares a weekly summary of hours and tasks. Billing periods are tracked as milestones.",
];

const OWNERSHIP_LINES = [
  "All work produced for this contract belongs to the client once the related milestone is paid.",
  "Source files and documentation are handed over with the final milestone.",
  "Either party can end the contract with a week's notice; approved work up to that point is settled as agreed.",
];

export function contractTerms(rng: Random, input: TermsInput): string {
  const scope = input.scope.map((item) => `- ${item}`).join("\n");
  const deliverables = input.deliverables.map((item) => `- ${item}`).join("\n");
  const structure =
    input.budgetType === "HOURLY"
      ? rng.pick(HOURLY_LINES)
      : `The work is split into ${input.milestoneCount} ${input.milestoneCount === 1 ? "milestone" : "milestones"}, each with its own amount and due date.`;
  return [
    `Scope of work:\n${scope}`,
    `Deliverables:\n${deliverables}`,
    `${structure} ${rng.pick(REVIEW_LINES)}`,
    rng.pick(PAYMENT_LINES),
    rng.pick(OWNERSHIP_LINES),
  ].join("\n\n");
}

const MILESTONE_DESCRIPTIONS = [
  "Covers {scope}. Submitted with a short note on what was done and anything that needs a decision.",
  "Includes {scope}, reviewed together on a short call before submission.",
  "{Scope}, delivered in the shared folder with notes.",
];

const HOURLY_PERIOD_DESCRIPTIONS = [
  "Billing period of about {hours} hours, logged weekly in the shared sheet.",
  "Around {hours} hours of work for this period, with a weekly summary of tasks.",
];

function capitalise(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function lowerStart(text: string): string {
  const second = text.charAt(1);
  return second && second !== second.toLowerCase() ? text : text.charAt(0).toLowerCase() + text.slice(1);
}

export function milestoneDescription(rng: Random, budgetType: BudgetType, scopeItem: string, hours: number): string {
  if (budgetType === "HOURLY") return rng.pick(HOURLY_PERIOD_DESCRIPTIONS).replace("{hours}", String(hours));
  const scope = lowerStart(scopeItem);
  return rng.pick(MILESTONE_DESCRIPTIONS).replace("{scope}", scope).replace("{Scope}", capitalise(scope));
}

const SUBMISSION_NOTES = [
  "Submitted {deliverable}. Notes on what changed and the open questions are in the shared document.",
  "Here is {deliverable}. Everything from the checklist is done; I've listed two small follow-ups for the next milestone.",
  "{Deliverable} is ready for review. I tested it against the brief and recorded a short walkthrough in the folder.",
  "All items for this milestone are complete. Let me know if you would like anything adjusted.",
];

export function submissionNote(rng: Random, deliverableNoun: string): string {
  return rng
    .pick(SUBMISSION_NOTES)
    .replace("{deliverable}", deliverableNoun)
    .replace("{Deliverable}", capitalise(deliverableNoun));
}

const REVISION_NOTES = [
  "Thanks. Could you tighten a couple of sections before we approve? My comments are in the document.",
  "Close. Two items from the brief are missing; I've marked them in the shared folder.",
  "Looks good overall. Please fix the small issues in my notes and resubmit.",
  "Could you adjust the wording and layout we discussed on the call? Everything else is fine.",
];

export function revisionNote(rng: Random): string {
  return rng.pick(REVISION_NOTES);
}

const APPROVAL_FEEDBACK = [
  "Looks good, thank you.",
  "Approved. Nice work on this one.",
  "Thanks, this is exactly what we needed.",
  "Approved. The notes made it easy to review.",
];

export function approvalFeedback(rng: Random): string | null {
  return rng.chance(0.6) ? rng.pick(APPROVAL_FEEDBACK) : null;
}

const CLIENT_CANCELLATION_REASONS = [
  "Our priorities changed and we have put this project on hold.",
  "The project was paused after a budget review this quarter.",
  "We decided to handle the remaining work in-house.",
];

const FREELANCER_CANCELLATION_REASONS = [
  "I can no longer give this project the time it needs, so I am ending it to let the client find someone else.",
  "A family matter means I have to step back from client work for a few weeks.",
];

export function cancellationReason(rng: Random, by: "CLIENT" | "FREELANCER"): string {
  return rng.pick(by === "CLIENT" ? CLIENT_CANCELLATION_REASONS : FREELANCER_CANCELLATION_REASONS);
}

const DECLINE_REASONS = [
  "The start date no longer works with my other commitments.",
  "I have taken on another project that overlaps with this timeline.",
  "After reading the terms, the scope is larger than I can take on right now.",
];

export function declineReason(rng: Random): string {
  return rng.pick(DECLINE_REASONS);
}

export function paymentReference(rng: Random): string | null {
  return rng.weighted<string | null>([
    ["UPI transfer", 35],
    ["Bank transfer (NEFT)", 30],
    ["Bank transfer (IMPS)", 15],
    [null, 20],
  ]);
}
