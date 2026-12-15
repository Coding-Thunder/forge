import "server-only";
import type { ReviewDirection } from "@/lib/domain/enums";
import type { Random } from "../random";
import { pickLeastUsed, type WritingUsage } from "../variety";

/**
 * Review comments. The tone always matches the rating: five stars are warm
 * and specific, four stars name one small issue, three stars are mixed, one
 * or two stars describe what went wrong without insults. Comments never
 * mention payments or earnings and never claim anything was verified.
 *
 * A comment is an opening sentence, usually followed by a second one. Within
 * a rating band any second sentence fits any opening, so a band of 24
 * openings and 20 second sentences gives about 500 different comments.
 * Placeholders: {name} (the reviewee's first name) and {project} (what the
 * work was, from the job template: "the dashboard rebuild"). Only openings
 * use them, so a comment names the person and the work at most once.
 * Many project nouns are plural ("the case studies"), so {project} is never
 * the subject of "is", "was" or "has".
 */

type Rating = 1 | 2 | 3 | 4 | 5;

interface CommentBand {
  openings: readonly string[];
  /** Second sentences; a comment may also end after its opening. */
  details: readonly string[];
}

type CommentBank = Record<Rating, CommentBand>;

const ABOUT_FREELANCER: CommentBank = {
  5: {
    openings: [
      "{name} delivered exactly what we needed.",
      "Excellent work from start to finish.",
      "{name} understood the brief quickly and asked the right questions.",
      "Very easy to work with, and the quality was better than we expected.",
      "Thoughtful, reliable and quick to respond.",
      "{name} brought ideas we had not considered and explained every trade-off.",
      "Careful, well-organised work on {project}.",
      "{name} made {project} feel easy, even though our brief was rough.",
      "One of the smoothest projects we have run with a freelancer.",
      "{name} was a real partner on {project}, not just someone ticking off tasks.",
      "Strong work and very clear communication.",
      "{name} turned a vague brief into a clear plan and then delivered it.",
      "We hired {name} for {project} and got more than we asked for.",
      "Professional, calm and very good at the craft.",
      "{name} kept {project} on track while our own priorities kept moving.",
      "Thorough, well thought-through work.",
      "{name} took ownership of {project} from day one.",
      "Fast, accurate and pleasant to work with.",
      "{name} listened carefully and got the details right.",
      "Exactly the kind of freelancer you hope to find.",
      "{name} handled {project} with real care.",
      "High-quality work, delivered step by step.",
      "{name} explained the plan in plain language and then stuck to it.",
      "Reliable from the first call, with no surprises at the end.",
    ],
    details: [
      "Updates came every few days without us having to ask.",
      "Feedback was always picked up within a day.",
      "Problems were flagged early instead of at the deadline.",
      "We will work together again.",
      "We are already planning the next piece of work together.",
      "Every change request was handled patiently.",
      "The final version needed no further changes.",
      "Highly recommended for anyone who wants things done properly.",
      "Everything was ready a few days before the date we agreed.",
      "The estimate was realistic and the scope never drifted.",
      "Small details we had not mentioned were noticed and handled.",
      "Clear about what was possible within our budget, which we appreciated.",
      "Would hire again without a second thought.",
      "We would gladly recommend them to other teams.",
      "Check-ins were short, focused and useful.",
      "Nothing was left half-finished.",
      "The wrap-up at the end was clear and complete.",
      "Honest about timelines, which made planning on our side much easier.",
      "Every deadline we agreed was met.",
      "It was clear the result mattered to them as much as it did to us.",
    ],
  },
  4: {
    openings: [
      "Good work overall, and {name} was responsive throughout.",
      "Solid work on {project}.",
      "Reliable and professional.",
      "Happy with the result.",
      "{name} did a good job and communicated well.",
      "A good experience overall.",
      "The end result was what we needed.",
      "{name} knows the work well and was easy to talk to.",
      "Good quality and a sensible approach to {project}.",
      "We got what we asked for, and {name} was pleasant to work with.",
      "Careful work and honest communication.",
      "{name} handled {project} well.",
      "Dependable work with clear explanations.",
      "Mostly smooth, with good results.",
    ],
    details: [
      "One round of changes took a little longer than planned.",
      "A couple of details needed a second pass.",
      "The timeline slipped by a few days, but we were told early.",
      "It took a little time to get used to our style at the start.",
      "Replies were sometimes slower in the second half.",
      "We had to send a reminder about one or two smaller items.",
      "The first version missed a few points in the brief, which were fixed quickly.",
      "Estimates could have been a little more precise.",
      "A bit more detail in the progress updates would have helped.",
      "The wrap-up could have been more detailed.",
      "We would have liked a few more check-ins early on.",
      "Finding time for calls took some effort.",
    ],
  },
  3: {
    openings: [
      "Mixed experience.",
      "The work was acceptable in the end.",
      "An average experience overall.",
      "{name} has the skills, but the project was harder than it needed to be.",
      "Parts of {project} went well, others did not.",
      "The result was usable, though it took longer than expected.",
      "Not a bad outcome, but not a smooth project either.",
      "{name} clearly knows the field, but working together was uneven.",
    ],
    details: [
      "Updates were irregular and we had to chase progress a few times.",
      "The work needed more revisions than we expected.",
      "Some parts needed rework from our side.",
      "Communication could have been more regular.",
      "Deadlines moved more than once.",
      "The brief was not always followed closely.",
      "Quality varied from one stage to the next.",
      "We spent more time reviewing than we had planned.",
    ],
  },
  2: {
    openings: [
      "This project did not go well.",
      "Disappointing overall.",
      "We expected more from {project}.",
      "The work we received was well below what we expected.",
    ],
    details: [
      "Several points in the brief were missed and the deadline slipped twice.",
      "Communication was slow and the work needed significant changes before we could use it.",
      "We had to rework a large part of it ourselves.",
      "Updates stopped for long stretches without warning.",
    ],
  },
  1: {
    openings: ["The project did not go as agreed.", "A frustrating experience.", "Unfortunately this did not work out."],
    details: [
      "Most of the work had to be redone by our team.",
      "Deadlines were missed repeatedly and the delivered work did not follow the brief.",
      "We stopped hearing back for days at a time.",
    ],
  },
};

const ABOUT_CLIENT: CommentBank = {
  5: {
    openings: [
      "A pleasure to work with.",
      "Great client.",
      "Respectful, organised and appreciative.",
      "One of the best clients I have worked with.",
      "A thoughtful client who cares about getting things right.",
      "Fair, friendly and easy to talk to.",
      "Very professional, with realistic expectations.",
      "{name} made {project} easy from the first call.",
      "{name} explained the goals of {project} clearly before anything started.",
      "{name} trusted my judgement and gave me room to do good work.",
      "Working with {name} on {project} was straightforward.",
      "{name} was well prepared for every call.",
      "{name} treats freelancers as part of the team.",
      "Everything I needed for {project} was ready on day one.",
      "Straightforward, kind and decisive.",
      "{name} knew exactly what they wanted.",
      "Clear goals and a friendly, well-run team.",
      "{name} was a calm and supportive client throughout {project}.",
      "Easy to work with and genuinely appreciative of the work.",
      "{name} kept {project} focused on what mattered most.",
    ],
    details: [
      "Feedback always arrived within a day.",
      "Questions were answered quickly.",
      "Changes were discussed openly and agreed in writing.",
      "Would gladly work together again.",
      "I hope to work on the next project too.",
      "Calls were short and always had a clear purpose.",
      "Highly recommended to other freelancers.",
      "It is rare to get such useful, timely feedback.",
      "The scope never drifted.",
      "Milestones were reviewed promptly and fairly.",
      "Requests came with enough detail to act on straight away.",
      "Access to the tools and files I needed was sorted out quickly.",
      "A smooth project from the first message to the last.",
      "Decisions never held the work up.",
      "Meetings started and ended on time.",
      "Messages were always clear and to the point.",
    ],
  },
  4: {
    openings: [
      "Good client with a clear brief.",
      "{name} was friendly and fair.",
      "Organised and easy to talk to.",
      "A good experience overall.",
      "{name} was clear about the goals of {project}.",
      "Pleasant to work with and open to suggestions.",
      "A solid client who respects the work.",
      "{name} was supportive throughout {project}.",
      "Reasonable expectations and a friendly team.",
      "Mostly a smooth project.",
      "{name} gave useful direction when it mattered.",
      "Good communication on the whole.",
    ],
    details: [
      "Feedback sometimes took a few days.",
      "The scope grew a little along the way, but we agreed on changes openly.",
      "A couple of decisions took longer than planned.",
      "Some requests arrived at short notice.",
      "Getting access to a few files took longer than expected.",
      "A few meetings were moved at the last minute.",
      "The brief changed slightly in the middle, which cost a few days.",
      "Reviews of the later milestones were a bit slower.",
      "Some details were only shared halfway through.",
      "More frequent check-ins would have helped near the end.",
    ],
  },
  3: {
    openings: [
      "The project was fine overall.",
      "An average experience.",
      "Workable, but not easy.",
      "{name} was polite, but {project} took far more effort than planned.",
      "Mixed experience.",
      "The brief itself was clear, but the rest was uneven.",
      "Not the smoothest project.",
    ],
    details: [
      "The scope changed a few times along the way.",
      "Feedback was often late, which made it hard to keep to the plan.",
      "Decisions took a long time.",
      "Several people gave conflicting feedback.",
      "It was sometimes hard to get a reply.",
      "Some agreed items were reopened late in the project.",
      "Planning was difficult because priorities moved often.",
    ],
  },
  2: {
    openings: ["Difficult project.", "Hard to plan around.", "This did not go smoothly.", "Unfortunately, working on {project} was frustrating."],
    details: [
      "Requirements kept changing and feedback was slow.",
      "Decisions were delayed for weeks at a time.",
      "The scope grew well beyond what we had agreed.",
    ],
  },
  1: {
    openings: ["Communication broke down partway through.", "A very difficult project.", "I would not take on a similar project with this client."],
    details: [
      "The scope ended up very different from the brief.",
      "Messages went unanswered for long periods.",
      "Agreed changes were reversed several times.",
    ],
  },
};

/** Mostly four and five stars, like an established marketplace. */
export function reviewRating(rng: Random): Rating {
  return rng.weighted<Rating>([
    [5, 58],
    [4, 30],
    [3, 8],
    [2, 3],
    [1, 1],
  ]);
}

/** Puts combinations the batch has not used ahead of sentences it has used least. */
const COMBINATION_WEIGHT = 1_000_000;

/**
 * A comment for the rating: the combination of opening and second sentence
 * the batch has used least, then the one whose sentences it has used least,
 * so no two reviews read the same while combinations remain. One random
 * draw, whatever the usage.
 */
export function reviewComment(
  rng: Random,
  direction: ReviewDirection,
  rating: Rating,
  values: { name: string; project: string },
  usage: WritingUsage,
): string {
  const band = (direction === "CLIENT_TO_FREELANCER" ? ABOUT_FREELANCER : ABOUT_CLIENT)[rating];
  // Counts "no second sentence" per band, as if it were one more sentence.
  const ending = `${direction}:${rating}:ending`;
  const pairs = band.openings.flatMap((opening) => ["", ...band.details].map((detail) => ({ opening, detail })));
  const { opening, detail } = pickLeastUsed(
    rng,
    pairs,
    (pair) =>
      usage.reviewComments.of(`${pair.opening} ${pair.detail}`) * COMBINATION_WEIGHT +
      usage.reviewSentences.of(pair.opening) +
      usage.reviewSentences.of(pair.detail || ending),
  );
  usage.reviewComments.add(`${opening} ${detail}`);
  usage.reviewSentences.add(opening);
  usage.reviewSentences.add(detail || ending);
  return (detail ? `${opening} ${detail}` : opening).replaceAll("{name}", values.name).replaceAll("{project}", values.project);
}
