import "server-only";
import type { AvailabilityStatus, BudgetType } from "@/lib/domain/enums";
import type { Random } from "../random";
import { lowerFirst } from "./index";

/**
 * Cover letters, invitation messages and private client notes. Cover letters
 * quote the job, name skills the freelancer and the job share, and mention a
 * portfolio project when the freelancer has a relevant one.
 */

export interface CoverLetterInput {
  jobTitle: string;
  clientFirstName: string;
  freelancerFirstName: string;
  /** Skill names shared by the job and the freelancer (most relevant first), at least one. */
  skills: readonly string[];
  /** "6 years", "1 year". */
  years: string;
  /** First items of the job's "what you'll work on" list. */
  scope: readonly string[];
  deliverableNoun: string;
  deliveryDays: number;
  budgetType: BudgetType;
  hoursPerWeek: number;
  availability: AvailabilityStatus;
  portfolioTitle: string | null;
}

const GREETINGS = ["Hi {client},", "Hello {client},", "Dear {client},", "Hello,"];

const OPENERS = [
  'I read your brief for "{title}" and it is close to the work I do most weeks.',
  'Your post about "{title}" caught my attention because I finished a very similar project recently.',
  'Thanks for the clear brief on "{title}". I have done this kind of work for several clients and would like to help.',
  'I would like to help with "{title}". It lines up well with my experience.',
  'I have read your description of "{title}" twice and I think I can help you get it done without surprises.',
];

const EXPERIENCE_ONE = [
  "I have {years} of experience, mostly with {s1}.",
  "Most of my {years} of freelance work has involved {s1}.",
];

const EXPERIENCE_TWO = [
  "I have {years} of experience with {s1} and {s2}.",
  "Over the last {years} I have worked mainly with {s1} and {s2}, which are central to your project.",
  "{s1} and {s2} are the core of my work, and I have used both on client projects for {years}.",
];

const EXPERIENCE_THREE = [
  "My {years} of experience covers {s1}, {s2} and {s3}, which match the skills you listed.",
  "I work with {s1}, {s2} and {s3} every week, and I have {years} of experience in this area.",
];

const PORTFOLIO_LINES = [
  'My portfolio project "{portfolio}" is a good example of how I approach this kind of work.',
  'You can see a similar piece of work in my portfolio: "{portfolio}".',
  'I have attached "{portfolio}" from my portfolio, which had a very similar brief.',
];

const APPROACH_LINES = [
  'I would start with the first point in your list, "{scope1}", and share a short written plan within two days.',
  'My first step would be "{scope1}". Once you have reviewed that, I would move on to "{scope2}".',
  'I would begin with "{scope1}" so we agree on the details early, then work through the rest of your list in order.',
  'For the first week I would focus on "{scope1}" and "{scope2}", with a short update at the end of each day.',
];

const FIXED_DELIVERY = [
  "I can complete this in about {days} days, with {deliverable} ready for your review early on.",
  "My estimate is {days} days for the full scope. You would see {deliverable} well before the end, so there is time for feedback.",
  "I expect this to take around {days} days, including a round of changes after you review {deliverable}.",
];

const HOURLY_DELIVERY = [
  "I can give this about {hours} hours a week and keep a simple log of the time spent.",
  "I have around {hours} hours a week for this and can adjust if the workload changes.",
  "I would plan for {hours} hours a week to start, and we can review that after the first two weeks.",
];

const AVAILABILITY_LINES: Record<AvailabilityStatus, readonly string[]> = {
  AVAILABLE: ["I can start this week.", "I can start as soon as you are ready.", "I am available to start within a few days."],
  LIMITED: ["I can start within ten days and keep a steady pace after that.", "I can start next week."],
  UNAVAILABLE: ["I can start once my current project wraps up in about two weeks."],
};

const CLOSINGS = [
  "Happy to answer any questions on a short call.",
  "If it helps, I can walk you through a similar project on a call.",
  "Thanks for reading. I look forward to hearing from you.",
  "Let me know if you would like more detail on any part of this.",
  "I am happy to adjust the plan once we have talked through your priorities.",
];

const SIGN_OFFS = ["Thanks,\n{freelancer}", "Best regards,\n{freelancer}", "{freelancer}", "Kind regards,\n{freelancer}"];

/** Fills `{key}` placeholders; skill names read in lower case mid-sentence unless they are names ("with endpoint management", "with React"). */
function fill(template: string, values: Record<string, string>): string {
  return template.replace(/\{(\w+)\}/g, (match, key: string, offset: number) => {
    const value = values[key];
    if (value === undefined) return match;
    const midSentence = !/(^|[.!?:\n])\s*$/.test(template.slice(0, offset));
    return /^s[1-3]$/.test(key) && midSentence ? lowerFirst(value) : value;
  });
}

export function coverLetter(rng: Random, input: CoverLetterInput): string {
  const [s1 = "this work", s2 = s1, s3 = s2] = input.skills;
  const [scope1 = input.deliverableNoun, scope2 = scope1] = input.scope;
  const values: Record<string, string> = {
    client: input.clientFirstName,
    title: input.jobTitle,
    years: input.years,
    s1,
    s2,
    s3,
    scope1,
    scope2,
    deliverable: input.deliverableNoun,
    days: String(input.deliveryDays),
    hours: String(input.hoursPerWeek),
    portfolio: input.portfolioTitle ?? "",
    freelancer: input.freelancerFirstName,
  };
  const experience =
    input.skills.length >= 3 ? EXPERIENCE_THREE : input.skills.length === 2 ? EXPERIENCE_TWO : EXPERIENCE_ONE;
  const middle = [fill(rng.pick(experience), values)];
  if (input.portfolioTitle) middle.push(fill(rng.pick(PORTFOLIO_LINES), values));
  const plan = [
    fill(rng.pick(APPROACH_LINES), values),
    fill(rng.pick(input.budgetType === "HOURLY" ? HOURLY_DELIVERY : FIXED_DELIVERY), values),
    rng.pick(AVAILABILITY_LINES[input.availability]),
  ];
  const paragraphs = [
    fill(rng.pick(GREETINGS), values),
    fill(rng.pick(OPENERS), values),
    middle.join(" "),
    plan.join(" "),
    rng.pick(CLOSINGS),
    fill(rng.pick(SIGN_OFFS), values),
  ];
  return paragraphs.join("\n\n");
}

const INVITATION_MESSAGES = [
  "Hi {freelancer}, your profile looks like a good fit for this. Would you like to send a proposal?",
  "Hello {freelancer}, I liked your portfolio and think you would be a good match for this project.",
  "Hi {freelancer}, we are looking for someone with your experience. Have a look at the brief and apply if it interests you.",
  "Hello {freelancer}, a colleague recommended your work. Let me know if this project suits your schedule.",
];

export function invitationMessage(rng: Random, freelancerFirstName: string): string | null {
  if (rng.chance(0.25)) return null;
  return fill(rng.pick(INVITATION_MESSAGES), { freelancer: freelancerFirstName });
}

const CLIENT_NOTES = [
  "Strong portfolio. Ask about availability in the first two weeks.",
  "Good fit on skills; bid is a little high. Discuss scope on a call.",
  "Clear proposal. Check references from the similar project.",
  "Shortlist for a call next week.",
  "Relevant experience in our industry.",
];

export function clientNote(rng: Random): string | null {
  return rng.chance(0.35) ? rng.pick(CLIENT_NOTES) : null;
}
