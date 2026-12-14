import "server-only";
import type { ReviewDirection } from "@/lib/domain/enums";
import type { Random } from "../random";

/**
 * Review comments. The tone always matches the rating: five stars are warm
 * and specific, three stars are mixed, one or two stars describe what went
 * wrong without insults.
 */

type CommentBank = Record<1 | 2 | 3 | 4 | 5, readonly string[]>;

const ABOUT_FREELANCER: CommentBank = {
  5: [
    "{name} delivered exactly what we needed, on time and with clear updates throughout. {Deliverable} was well documented and easy for our team to pick up.",
    "Excellent work. {name} asked the right questions at the start, kept us informed every few days and finished ahead of the deadline.",
    "Very easy to work with. {name} understood the brief quickly and the quality of {deliverable} was better than we expected.",
    "Thoughtful, reliable and quick to respond. {name} handled feedback well and the final result needed no further changes.",
    "{name} brought good ideas we had not considered and explained every trade-off clearly. We will work together again.",
    "Great communication and careful work. {name} flagged problems early instead of waiting for the deadline.",
  ],
  4: [
    "Good work overall. {name} was responsive and {deliverable} met the brief; one round of changes took a little longer than planned.",
    "{name} did solid work and communicated well. A couple of details needed a second pass, but the end result was what we needed.",
    "Reliable and professional. The timeline slipped by a few days, but {name} told us early and the quality was good.",
    "Happy with the result. {name} needed a bit of guidance on our style at the start and picked it up quickly.",
  ],
  3: [
    "The work was acceptable but needed more revisions than expected. Communication could have been more regular.",
    "{name} has the skills, but updates were irregular and we had to chase progress a few times. The final delivery was fine.",
    "Mixed experience. Parts of {deliverable} were good, others needed rework from our side.",
  ],
  2: [
    "We received {deliverable}, but it missed several points in the brief and the deadline slipped twice.",
    "Communication was slow and the work needed significant changes before we could use it.",
  ],
  1: [
    "The project did not go as agreed. Most of the work had to be redone by our team.",
    "Deadlines were missed repeatedly and the delivered work did not follow the brief.",
  ],
};

const ABOUT_CLIENT: CommentBank = {
  5: [
    "A pleasure to work with. Clear brief, quick feedback and a well-organised team.",
    "{name} knew exactly what they wanted and gave useful feedback within a day every time. Would gladly work together again.",
    "Great client. Requirements were clear, questions were answered quickly and decisions were made without delays.",
    "Respectful, organised and appreciative. {name} made the project easy from the first call to the handover.",
  ],
  4: [
    "Good client with a clear brief. Feedback sometimes took a few days, but questions were always answered.",
    "{name} was friendly and fair. The scope grew a little during the project, but we agreed on changes openly.",
    "Organised and easy to talk to. A couple of decisions took longer than planned, otherwise a smooth project.",
  ],
  3: [
    "The project was fine, though the scope changed a few times along the way.",
    "Feedback was often late, which made it hard to keep to the plan. The brief itself was clear.",
  ],
  2: ["Requirements kept changing and feedback was slow, which made planning hard."],
  1: ["Communication broke down partway through and the scope ended up very different from the brief."],
};

/** Mostly four and five stars, like an established marketplace. */
export function reviewRating(rng: Random): 1 | 2 | 3 | 4 | 5 {
  return rng.weighted<1 | 2 | 3 | 4 | 5>([
    [5, 58],
    [4, 30],
    [3, 8],
    [2, 3],
    [1, 1],
  ]);
}

export function reviewComment(
  rng: Random,
  direction: ReviewDirection,
  rating: 1 | 2 | 3 | 4 | 5,
  revieweeFirstName: string,
  deliverableNoun: string,
): string {
  const bank = direction === "CLIENT_TO_FREELANCER" ? ABOUT_FREELANCER : ABOUT_CLIENT;
  const deliverable = deliverableNoun.charAt(0).toUpperCase() + deliverableNoun.slice(1);
  return rng
    .pick(bank[rating])
    .replaceAll("{name}", revieweeFirstName)
    .replaceAll("{Deliverable}", deliverable)
    .replaceAll("{deliverable}", deliverableNoun);
}
