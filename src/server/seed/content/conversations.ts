import "server-only";
import type { CategoryContent } from "./catalog";
import type { Random } from "../random";

/**
 * Message threads between a client and a freelancer. Threads always start
 * with the client and alternate strictly, so `thread[i]` is the client's
 * message for even `i` and the freelancer's for odd `i`. The last exchange
 * matches how the proposal or contract ended.
 */

type Pair = readonly [client: string, freelancer: string];

export type ProposalThreadOutcome = "SUBMITTED" | "SHORTLISTED" | "REJECTED" | "WITHDRAWN";
export type ContractThreadOutcome = "PENDING_ACCEPTANCE" | "DECLINED" | "ACTIVE" | "COMPLETED" | "CANCELLED";

interface People {
  clientFirstName: string;
  freelancerFirstName: string;
}

function fill(text: string, values: Record<string, string>): string {
  return text.replace(/\{(\w+)\}/g, (match, key: string) => values[key] ?? match);
}

/**
 * `count` messages: the opening exchange, as many middle exchanges as fit,
 * and the closing exchange (or only its client half when `count` is odd).
 */
function assemble(rng: Random, open: Pair, middle: readonly Pair[], close: Pair, count: number): string[] {
  if (count <= 0) return [];
  if (count === 1) return [open[0]];
  const out: string[] = [open[0], open[1]];
  if (count === 2) return out;
  const remaining = count - 2;
  const middlePairs = remaining % 2 === 0 ? (remaining - 2) / 2 : (remaining - 1) / 2;
  const pool = rng.shuffle(middle);
  for (let index = 0; index < middlePairs; index += 1) {
    const pair = pool[index % Math.max(1, pool.length)];
    if (!pair) break;
    out.push(pair[0], pair[1]);
  }
  while (out.length < count - (remaining % 2 === 0 ? 2 : 1)) {
    out.push("Thanks, noted.", "Sounds good.");
  }
  out.push(close[0]);
  if (remaining % 2 === 0) out.push(close[1]);
  return out.slice(0, count);
}

const PROPOSAL_OPENERS = [
  "Hi {freelancer}, thanks for your proposal. {question}",
  "Thanks for applying, {freelancer}. I have one question before we decide. {question}",
  "Hello {freelancer}, your proposal stood out. {question}",
];

const ANSWER_PREFIXES = ["", "Good question. ", "Thanks for asking. ", "Happy to explain. "];

const PROPOSAL_MIDDLE: readonly Pair[] = [
  [
    "That helps. What would you need from us to get started?",
    "Access to your current material, a short call to agree priorities and one person who can answer questions during the week.",
  ],
  [
    "Could you share a rough timeline for the first part?",
    "About a week after kickoff for {deliverable}, then we can plan the rest together.",
  ],
  [
    "How do you prefer to communicate during a project?",
    "Messages here for day-to-day questions and a short weekly call. I usually reply within a working day.",
  ],
  [
    "Is your bid flexible if we reduce the scope a little?",
    "Yes. If we drop the lower-priority items I can adjust the bid to match.",
  ],
  [
    "Can you share one more example of similar work?",
    "Sure, I've added a similar project to my portfolio. Happy to walk you through it on a call.",
  ],
  [
    "Do you work with overlapping hours for calls?",
    "Yes. I keep a few hours each day free for calls and quick questions.",
  ],
];

const PROPOSAL_CLOSES: Record<ProposalThreadOutcome, Pair> = {
  SUBMITTED: [
    "Thanks, we are still reviewing proposals and will get back to you by the end of the week.",
    "Thanks for letting me know. Happy to answer anything else in the meantime.",
  ],
  SHORTLISTED: [
    "Thanks. We've shortlisted you and will decide after a couple of calls this week.",
    "Great, thank you. I'm free for a call most afternoons.",
  ],
  REJECTED: [
    "Thanks for your time, {freelancer}. We've decided to go with someone whose recent work is closer to our product.",
    "Thanks for letting me know, and good luck with the project.",
  ],
  WITHDRAWN: [
    "I noticed you withdrew your proposal. Is everything all right?",
    "Yes, thanks for asking. I've taken on another project and won't have the time for this one.",
  ],
};

export interface ProposalThreadInput extends People {
  category: CategoryContent;
  outcome: ProposalThreadOutcome;
  deliverableNoun: string;
}

export function proposalThread(rng: Random, input: ProposalThreadInput, count: number): string[] {
  const values = { freelancer: input.freelancerFirstName, client: input.clientFirstName, deliverable: input.deliverableNoun };
  const questions = input.category.clientQuestions;
  const answers = input.category.freelancerAnswers;
  const qa: Pair[] = questions.map((question, index) => [question, answers[index] ?? answers[0] ?? "Happy to explain on a call."]);
  const [first, ...rest] = rng.shuffle(qa);
  const opener = first ?? ["What would your first week look like?", "A short kickoff call, a written plan and a first draft to review."];
  const open: Pair = [
    fill(rng.pick(PROPOSAL_OPENERS), { ...values, question: opener[0] }),
    `${rng.pick(ANSWER_PREFIXES)}${opener[1]}`,
  ];
  const middle = [...rest, ...PROPOSAL_MIDDLE].map(([client, freelancer]): Pair => [fill(client, values), fill(freelancer, values)]);
  const close = PROPOSAL_CLOSES[input.outcome];
  return assemble(rng, open, middle, [fill(close[0], values), fill(close[1], values)], count);
}

const KICKOFFS = [
  "Welcome aboard, {freelancer}. I've shared the brief and access details in the folder.",
  "Hi {freelancer}, glad to be working together. The kickoff notes are in the shared document.",
  "Thanks for accepting, {freelancer}. Everything you need should be in the folder; tell me if anything is missing.",
];

const KICKOFF_REPLIES = [
  'Thanks, {client}. I\'ve gone through everything and I\'ll start with "{milestone}".',
  "Thank you. I have what I need to start; first update by the end of the week.",
  'Thanks for the warm welcome. I\'ll share a short plan for "{milestone}" tomorrow.',
];

const OFFER_OPENERS = [
  "Hi {freelancer}, I've sent the contract offer. Let me know if the terms work for you.",
  "Hello {freelancer}, the offer is in your inbox. Happy to adjust the milestone dates if needed.",
];

/** The reply comes before the freelancer decides, so a declined offer starts like a pending one. */
const OFFER_REPLIES: readonly string[] = [
  "Thanks, I'm reading through the terms now and will reply today.",
  "Thank you. I'll review the milestones this evening and confirm.",
];

const WORK_MIDDLE: readonly Pair[] = [
  ["Thanks for the update. Let me know if anything is blocked.", "{progress}"],
  ['How is "{milestone}" coming along?', "{progress}"],
  [
    "This looks good so far. Could you make the small changes from my notes in the shared document?",
    "Done. The updated version is in the folder.",
  ],
  ["I've approved the milestone. Thanks for the clear notes.", "Thank you. Moving on to the next part now."],
  ["Can we move our weekly call to Thursday this week?", "Thursday works. Same time?"],
  ["Quick question: will the next part need anything from our side?", "Only a review of the draft when it's ready. I'll send it with notes."],
];

const OFFER_MIDDLE: readonly Pair[] = [
  [
    "Do you have any questions about the milestones?",
    "Just one: could the first due date move by two days? Otherwise the terms look fine.",
  ],
  ["We can start whenever suits you after the offer is settled.", "Thanks, that makes planning easier."],
];

const CONTRACT_CLOSES: Record<ContractThreadOutcome | "CANCELLED_BY_FREELANCER", Pair> = {
  COMPLETED: [
    "Everything is approved and I've marked the contract as completed. Thank you for the great work.",
    "Thank you, {client}. It was a pleasure working with you, and I'm happy to help again.",
  ],
  ACTIVE: ["Thanks, looking forward to the next update.", "Will do. Next update by Friday."],
  CANCELLED: [
    "We've had to put the project on hold, so I've cancelled the contract. Thank you for your work so far.",
    "Understood. Everything done so far is in the shared folder.",
  ],
  CANCELLED_BY_FREELANCER: [
    "I saw your note about stepping back. Thanks for telling us early.",
    "Thank you for understanding. Everything done so far is in the shared folder.",
  ],
  PENDING_ACCEPTANCE: ["Great, let me know once you've had a chance to review.", "Will do. I'll confirm by tomorrow."],
  DECLINED: [
    "I saw that you declined the offer. No problem, and good luck with your current project.",
    "Thank you, and sorry for the change of plans. I hope we can work together another time.",
  ],
};

export interface ContractThreadInput extends People {
  category: CategoryContent;
  outcome: ContractThreadOutcome;
  cancelledBy: "CLIENT" | "FREELANCER" | null;
  milestoneTitles: readonly string[];
}

export function contractThread(rng: Random, input: ContractThreadInput, count: number): string[] {
  const values = {
    freelancer: input.freelancerFirstName,
    client: input.clientFirstName,
    milestone: input.milestoneTitles[0] ?? "the first milestone",
  };
  const offerOnly = input.outcome === "PENDING_ACCEPTANCE" || input.outcome === "DECLINED";
  const open: Pair = offerOnly
    ? [fill(rng.pick(OFFER_OPENERS), values), fill(rng.pick(OFFER_REPLIES), values)]
    : [fill(rng.pick(KICKOFFS), values), fill(rng.pick(KICKOFF_REPLIES), values)];
  const progress = rng.shuffle(input.category.progressNotes);
  let progressIndex = 0;
  const middle = (offerOnly ? OFFER_MIDDLE : WORK_MIDDLE).map(([client, freelancer]): Pair => {
    const milestone = input.milestoneTitles.length > 0 ? rng.pick(input.milestoneTitles) : values.milestone;
    const note = progress.length > 0 ? (progress[progressIndex++ % progress.length] ?? "") : "Making good progress; update soon.";
    return [fill(client, { ...values, milestone }), fill(freelancer, { ...values, milestone, progress: note })];
  });
  const closeKey = input.outcome === "CANCELLED" && input.cancelledBy === "FREELANCER" ? "CANCELLED_BY_FREELANCER" : input.outcome;
  const close = CONTRACT_CLOSES[closeKey];
  return assemble(rng, open, middle, [fill(close[0], values), fill(close[1], values)], count);
}
