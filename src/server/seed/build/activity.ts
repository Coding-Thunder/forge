import "server-only";
import { formatMoney } from "@/lib/money";
import type { NotificationType } from "@/lib/domain/enums";
import { messagePreview } from "@/server/services/messaging/keys";
import {
  contractThread,
  proposalThread,
  type ContractThreadOutcome,
  type ProposalThreadOutcome,
} from "../content/conversations";
import type { IdFactory } from "../ids";
import type { Random } from "../random";
import { addMs, DAY_MS, daysBefore, HOUR_MS, maxDate, minDate, MINUTE_MS, SECOND_MS } from "../time";
import {
  requireId,
  type World,
  type WorldClient,
  type WorldContract,
  type WorldConversation,
  type WorldMessage,
  type WorldNotification,
  type WorldProposal,
  type WorldUser,
} from "../world";

/**
 * Conversations, messages and notifications. Message threads alternate
 * between the client and the freelancer; contract conversations also carry
 * the system messages the contract service posts. Read state is replayed
 * message by message with the messaging service's rules, so unread counts,
 * previews and "new message" notifications agree with each other.
 */

const LATEST_OFFSET_MS = 5 * MINUTE_MS;

function contractPath(user: WorldUser, contract: WorldContract): string {
  const id = requireId(contract).toHexString();
  return user.role === "CLIENT" ? `/client/contracts/${id}` : `/dashboard/projects/${id}`;
}

function amountText(contract: WorldContract): string {
  return contract.type === "HOURLY" ? `${formatMoney(contract.amount)} an hour` : formatMoney(contract.amount);
}

function clientName(client: WorldClient): string {
  return client.displayName;
}

// Notifications ----------------------------------------------------------------------------

function notification(
  user: WorldUser,
  type: NotificationType,
  at: Date,
  title: string,
  body: string,
  link: () => string,
  data: () => Record<string, string>,
): WorldNotification {
  return { id: null, createdAt: at, user, type, title, body, link, data, readAt: null, readFixed: false };
}

/** Every notification the real services would have sent for the world's records (messages excluded). */
export function notificationCandidates(world: World): WorldNotification[] {
  const out: WorldNotification[] = [];
  for (const proposal of world.proposals) {
    const job = proposal.job;
    const freelancer = proposal.freelancer;
    const proposalId = () => requireId(proposal).toHexString();
    const jobId = () => requireId(job).toHexString();
    const ids = () => ({ jobId: jobId(), proposalId: proposalId() });
    const days = proposal.deliveryDays;
    out.push(
      notification(
        job.client,
        "PROPOSAL_RECEIVED",
        proposal.createdAt,
        `New proposal for ${job.title}`,
        `${freelancer.fullName} sent a proposal with a bid of ${formatMoney(proposal.bidAmount)}${job.budgetType === "HOURLY" ? " an hour" : ""}, delivered in ${days} ${days === 1 ? "day" : "days"}.`,
        () => `/client/jobs/${jobId()}?tab=applicants&proposal=${proposalId()}`,
        ids,
      ),
    );
    for (const change of proposal.history.slice(1)) {
      if (change.status === "SHORTLISTED" && change.by === job.client && !proposal.history.some((entry) => entry.status === "ACCEPTED" && entry.at.getTime() < change.at.getTime())) {
        out.push(
          notification(freelancer, "PROPOSAL_SHORTLISTED", change.at, "Your proposal was shortlisted", `${clientName(job.client)} shortlisted your proposal for "${job.title}".`, () => `/dashboard/applications/${proposalId()}`, ids),
        );
      } else if (change.status === "REJECTED") {
        out.push(
          notification(freelancer, "PROPOSAL_REJECTED", change.at, "Update on your proposal", `${clientName(job.client)} decided not to go ahead with your proposal for "${job.title}".`, () => `/dashboard/applications/${proposalId()}`, ids),
        );
      } else if (change.status === "WITHDRAWN") {
        out.push(
          notification(job.client, "PROPOSAL_WITHDRAWN", change.at, `${freelancer.fullName} withdrew a proposal`, `${freelancer.fullName} withdrew their proposal for "${job.title}".`, () => `/client/jobs/${jobId()}?tab=applicants`, ids),
        );
      }
    }
  }

  for (const invitation of world.invitations) {
    const job = invitation.job;
    const ids = () => ({ jobId: requireId(job).toHexString(), invitationId: requireId(invitation).toHexString() });
    const name = clientName(job.client);
    out.push(
      notification(invitation.freelancer, "INVITATION_RECEIVED", invitation.createdAt, `${name} invited you to a job`, `${name} invited you to apply to "${job.title}".${invitation.message ? `\n\n${invitation.message}` : ""}`, () => "/dashboard/invitations", ids),
    );
    if (invitation.status === "DECLINED" && invitation.respondedAt) {
      const fullName = invitation.freelancer.fullName;
      out.push(
        notification(job.client, "INVITATION_RESPONDED", invitation.respondedAt, `${fullName} declined your invitation`, `${fullName} declined your invitation to apply to "${job.title}".`, () => `/client/jobs/${requireId(job).toHexString()}?tab=invite`, ids),
      );
    }
  }

  for (const contract of world.contracts) {
    const { client, freelancer, title } = contract;
    const contractIds = () => ({ contractId: requireId(contract).toHexString() });
    out.push(
      notification(freelancer, "CONTRACT_OFFERED", contract.createdAt, "New contract offer", `${client.fullName} sent you a contract offer for "${title}" (${amountText(contract)}). Review the terms, then accept or decline it.`, () => contractPath(freelancer, contract), () => ({ ...contractIds(), proposalId: requireId(contract.proposal).toHexString() })),
    );
    if (contract.acceptedAt) {
      out.push(
        notification(client, "CONTRACT_ACCEPTED", contract.acceptedAt, "Contract accepted", `${freelancer.fullName} accepted "${title}". The contract is active and work can start.`, () => contractPath(client, contract), contractIds),
      );
    }
    if (contract.declinedAt) {
      out.push(
        notification(client, "CONTRACT_DECLINED", contract.declinedAt, "Contract offer declined", `${freelancer.fullName} declined "${title}": ${contract.declineReason ?? ""}`.trim(), () => contractPath(client, contract), contractIds),
      );
    }
    if (contract.completedAt) {
      out.push(
        notification(freelancer, "CONTRACT_COMPLETED", contract.completedAt, "Contract completed", `${client.fullName} marked "${title}" as completed. You can now review each other.`, () => contractPath(freelancer, contract), contractIds),
        notification(client, "CONTRACT_COMPLETED", contract.completedAt, "Contract completed", `"${title}" is completed. Leave a review for the freelancer while it is fresh.`, () => contractPath(client, contract), contractIds),
      );
    }
    if (contract.cancellation) {
      const by = contract.cancellation.by;
      const other: WorldUser = by === client ? freelancer : client;
      out.push(
        notification(other, "CONTRACT_CANCELLED", contract.cancellation.at, "Contract cancelled", `${by.fullName} cancelled "${title}": ${contract.cancellation.reason}`, () => contractPath(other, contract), contractIds),
      );
    }
    for (const milestone of contract.milestones) {
      const ids = () => ({ contractId: requireId(contract).toHexString(), milestoneId: requireId(milestone).toHexString() });
      const amount = formatMoney(milestone.amount);
      const revisions = milestone.revisions;
      for (const revision of revisions) {
        const submittedAt = maxDate(addMs(revision.at, -HOUR_MS), addMs(milestone.startedAt ?? milestone.createdAt, MINUTE_MS));
        out.push(
          notification(client, "MILESTONE_SUBMITTED", submittedAt, "Milestone submitted", `${freelancer.fullName} submitted "${milestone.title}" on "${title}" for your review.`, () => contractPath(client, contract), ids),
          notification(freelancer, "MILESTONE_CHANGES_REQUESTED", revision.at, "Changes requested", `${client.fullName} asked for changes to "${milestone.title}": ${revision.note}`, () => contractPath(freelancer, contract), ids),
        );
      }
      if (milestone.submission && (milestone.status !== "CHANGES_REQUESTED" || revisions.length === 0)) {
        const resubmitted = revisions.some((revision) => revision.at.getTime() < (milestone.submission?.at.getTime() ?? 0));
        out.push(
          notification(client, "MILESTONE_SUBMITTED", milestone.submission.at, resubmitted ? "Milestone resubmitted" : "Milestone submitted", `${freelancer.fullName} submitted "${milestone.title}" on "${title}" for your review.`, () => contractPath(client, contract), ids),
        );
      }
      if (milestone.approval) {
        out.push(
          notification(freelancer, "MILESTONE_APPROVED", milestone.approval.at, "Milestone approved", `${client.fullName} approved "${milestone.title}" (${amount}) on "${title}".`, () => contractPath(freelancer, contract), ids),
        );
      }
      if (milestone.payment.recordedAt) {
        const reference = milestone.payment.reference;
        out.push(
          notification(freelancer, "PAYMENT_RECORDED", milestone.payment.recordedAt, "Payment recorded as paid outside FORGE", `${client.fullName} recorded "${milestone.title}" (${amount}) as paid outside FORGE${reference ? ` (reference ${reference})` : ""}. Confirm once the money reaches you.`, () => contractPath(freelancer, contract), ids),
        );
      }
      if (milestone.payment.confirmedAt) {
        out.push(
          notification(client, "PAYMENT_CONFIRMED", milestone.payment.confirmedAt, "Payment receipt confirmed", `${freelancer.fullName} confirmed receiving the payment for "${milestone.title}" (${amount}), paid outside FORGE.`, () => contractPath(client, contract), ids),
        );
      }
    }
    for (const review of contract.reviews) {
      out.push(
        notification(review.reviewee, "REVIEW_RECEIVED", review.createdAt, "New review", `${review.reviewer.fullName} left you a ${review.rating}-star review for "${title}".`, () => contractPath(review.reviewee, contract), () => ({ contractId: requireId(contract).toHexString(), reviewId: requireId(review).toHexString() })),
      );
    }
  }
  return out;
}

/**
 * Keeps `target` notifications (all of them when `target` is null): the
 * showcase accounts' notifications first, then a random sample of the rest.
 * Older notifications are mostly read; message notifications keep the read
 * time the conversation replay gave them.
 */
export function selectNotifications(rng: Random, candidates: WorldNotification[], target: number | null, anchor: Date): WorldNotification[] {
  const pinned = candidates.filter((entry) => entry.user.showcase);
  const rest = candidates.filter((entry) => !entry.user.showcase);
  const limit = target ?? candidates.length;
  const keep = [...pinned.slice(0, limit), ...rng.sample(rest, Math.max(0, limit - pinned.length))];
  const chosen = keep.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  const latest = daysBefore(anchor, 1 / (24 * 60));
  for (const entry of chosen) {
    if (entry.readFixed) continue;
    const ageDays = (anchor.getTime() - entry.createdAt.getTime()) / DAY_MS;
    if (!rng.chance(ageDays > 7 ? 0.85 : 0.4)) continue;
    const readAt = minDate(addMs(entry.createdAt, rng.float(10, 72 * 60) * MINUTE_MS), latest);
    entry.readAt = readAt.getTime() > entry.createdAt.getTime() ? readAt : null;
  }
  return chosen;
}

// Conversations ----------------------------------------------------------------------------

interface Thread {
  conversation: WorldConversation;
  outcome: ProposalThreadOutcome | ContractThreadOutcome;
  start: Date;
  end: Date;
  /** The closing exchange happens after this moment (completion, cancellation, decision). */
  closeAfter: Date | null;
  system: { at: Date; body: string }[];
  weight: number;
  cap: number;
  /** Showcase: the thread ends with a message from the other person that this account has not read yet. */
  unreadFor: WorldUser | null;
}

const PROPOSAL_THREAD_MAX = 12;
/** Open conversations per showcase account that end with an unread message. */
const SHOWCASE_UNREAD_THREADS = 2;
const CONTRACT_THREAD_MAX = 16;
const OFFER_THREAD_MAX = 8;

function proposalOutcome(proposal: WorldProposal): ProposalThreadOutcome | null {
  // Proposals that had an offer talk in the contract conversation instead.
  if (proposal.history.some((change) => change.status === "ACCEPTED")) return null;
  switch (proposal.status) {
    case "SUBMITTED":
    case "SHORTLISTED":
    case "REJECTED":
    case "WITHDRAWN":
      return proposal.status;
    case "ACCEPTED":
      return null;
  }
}

function contractOutcome(contract: WorldContract): ContractThreadOutcome {
  return contract.status === "DISPUTED" ? "ACTIVE" : contract.status;
}

function lastChangeAt(proposal: WorldProposal): Date | null {
  return proposal.history.length > 1 ? (proposal.history[proposal.history.length - 1]?.at ?? null) : null;
}

/** The system messages the contract service posts, one second after each event. */
function contractSystemMessages(contract: WorldContract): { at: Date; body: string }[] {
  const { client, freelancer } = contract;
  const out = [
    {
      at: addMs(contract.createdAt, SECOND_MS),
      body: `${client.fullName} sent a contract offer: "${contract.title}" (${amountText(contract)}). ${freelancer.fullName} can accept or decline it.`,
    },
  ];
  if (contract.acceptedAt) out.push({ at: addMs(contract.acceptedAt, SECOND_MS), body: `${freelancer.fullName} accepted the contract. It is now active.` });
  if (contract.declinedAt) out.push({ at: addMs(contract.declinedAt, SECOND_MS), body: `${freelancer.fullName} declined the contract offer.` });
  if (contract.completedAt) {
    out.push({ at: addMs(contract.completedAt, SECOND_MS), body: `${client.fullName} marked the contract as completed. Both of you can now leave a review.` });
  }
  if (contract.cancellation) out.push({ at: addMs(contract.cancellation.at, SECOND_MS), body: `${contract.cancellation.by.fullName} cancelled the contract.` });
  return out;
}

/** A conversation without messages yet (its id is assigned once the thread is kept). */
function conversationFor(proposal: WorldProposal, contract: WorldContract | null, at: Date): WorldConversation {
  return {
    id: null,
    createdAt: at,
    updatedAt: at,
    client: proposal.job.client,
    freelancer: proposal.freelancer,
    type: contract ? "CONTRACT" : "PROPOSAL",
    job: proposal.job,
    proposal,
    contract,
    messages: [],
    reads: [],
    unread: [],
  };
}

/** `count` sorted moments in [start, end], at least a second apart. */
function spread(rng: Random, start: Date, end: Date, count: number): Date[] {
  if (count <= 0) return [];
  const span = Math.max(count * SECOND_MS, end.getTime() - start.getTime());
  const points = Array.from({ length: count }, () => rng.next())
    .sort((a, b) => a - b)
    .map((fraction) => start.getTime() + Math.floor(span * fraction));
  for (let index = 1; index < points.length; index += 1) {
    const previous = points[index - 1] ?? start.getTime();
    if ((points[index] ?? 0) <= previous) points[index] = previous + SECOND_MS;
  }
  return points.map((value) => new Date(value));
}

export interface ConversationPlanOptions {
  /** Messages in total (system messages included). */
  messages: number;
  /** Share of proposals without an offer that get a conversation. */
  proposalShare: number;
}

function contractThreads(world: World, latest: Date): Thread[] {
  return world.contracts.map((contract) => {
    const outcome = contractOutcome(contract);
    const offerOnly = outcome === "PENDING_ACCEPTANCE" || outcome === "DECLINED";
    const closeAfter = contract.completedAt ?? contract.cancellation?.at ?? contract.declinedAt ?? null;
    return {
      conversation: conversationFor(contract.proposal, contract, contract.createdAt),
      outcome,
      start: addMs(contract.acceptedAt ?? contract.createdAt, 10 * MINUTE_MS),
      end: closeAfter ? minDate(addMs(closeAfter, 36 * HOUR_MS), latest) : latest,
      closeAfter,
      system: contractSystemMessages(contract),
      weight: offerOnly ? 1 : outcome === "CANCELLED" ? 2 : 3,
      cap: offerOnly ? OFFER_THREAD_MAX : CONTRACT_THREAD_MAX,
      unreadFor: null,
    };
  });
}

/**
 * Builds conversations and exactly `messages` messages (fewer only when
 * nothing exists to talk about), plus the "new message" notifications the
 * messaging service would have sent, with read times that follow the replies.
 */
export function buildConversations(rng: Random, ids: IdFactory, world: World, options: ConversationPlanOptions): { notifications: WorldNotification[] } {
  if (options.messages <= 0) return { notifications: [] };
  const latest = new Date(world.anchor.getTime() - LATEST_OFFSET_MS);
  const threads = contractThreads(world, latest);

  const systemTotal = threads.reduce((sum, thread) => sum + thread.system.length, 0);
  const includeSystem = options.messages >= systemTotal + 2 * threads.length;
  if (!includeSystem) for (const thread of threads) thread.system = [];
  const contractCapacity = threads.reduce((sum, thread) => sum + thread.cap + thread.system.length, 0);

  const eligible = world.proposals.filter((proposal) => proposalOutcome(proposal) !== null);
  const needed = Math.ceil(Math.max(0, options.messages - contractCapacity) / PROPOSAL_THREAD_MAX);
  const wanted = Math.min(eligible.length, Math.max(Math.round(eligible.length * options.proposalShare), needed));
  const picked = new Set(rng.sample(eligible, wanted));
  for (const proposal of eligible) {
    if (!picked.has(proposal)) continue;
    const outcome = proposalOutcome(proposal);
    if (!outcome) continue;
    const decided = outcome === "SUBMITTED" ? null : lastChangeAt(proposal);
    const ceiling = decided ? addMs(decided, -10 * MINUTE_MS) : latest;
    const start = minDate(addMs(proposal.createdAt, rng.float(1, 48) * HOUR_MS), ceiling);
    if (start.getTime() <= proposal.createdAt.getTime() || start.getTime() >= latest.getTime()) continue;
    threads.push({
      conversation: conversationFor(proposal, null, start),
      outcome,
      start,
      end: decided ? minDate(addMs(decided, 2 * DAY_MS), latest) : minDate(addMs(start, 7 * DAY_MS), latest),
      closeAfter: decided,
      system: [],
      weight: 1.2,
      cap: PROPOSAL_THREAD_MAX,
      unreadFor: null,
    });
  }

  // Every conversation gets at least one message (two when the budget allows).
  let userBudget = options.messages - (includeSystem ? systemTotal : 0);
  while (threads.length > 0 && userBudget < threads.length * 2 && !threads[threads.length - 1]?.conversation.contract) threads.pop();
  while (threads.length > 0 && userBudget < threads.length) threads.pop();
  if (threads.length === 0) return { notifications: [] };

  const counts = new Map<Thread, number>();
  const base = userBudget >= threads.length * 2 ? 2 : 1;
  for (const thread of threads) counts.set(thread, base);
  userBudget -= base * threads.length;
  const totalWeight = threads.reduce((sum, thread) => sum + thread.weight, 0);
  let left = userBudget;
  for (const thread of threads) {
    const current = counts.get(thread) ?? 0;
    const extra = Math.min(Math.floor((userBudget * thread.weight) / totalWeight), Math.max(0, thread.cap - current));
    counts.set(thread, current + extra);
    left -= extra;
  }
  for (const capped of [true, false]) {
    let progress = true;
    while (left > 0 && progress) {
      progress = false;
      for (const thread of rng.shuffle(threads)) {
        if (left <= 0) break;
        const current = counts.get(thread) ?? 0;
        if (capped && current >= thread.cap) continue;
        counts.set(thread, current + 1);
        left -= 1;
        progress = true;
      }
    }
  }

  keepShowcaseUnread(threads, counts, base);

  const ordered = threads
    .map((thread, index) => ({ thread, index }))
    .sort((a, b) => a.thread.conversation.createdAt.getTime() - b.thread.conversation.createdAt.getTime() || a.index - b.index);
  const notifications: WorldNotification[] = [];
  ordered.forEach(({ thread }, position) => {
    thread.conversation.id = ids.next(thread.conversation.createdAt);
    notifications.push(...writeThread(rng.fork(`thread:${position}`), ids, world, thread, counts.get(thread) ?? 0));
  });
  return { notifications };
}

/** Whether a thread's last message is from the client: messages alternate, starting with the client. */
function endsWithClient(count: number): boolean {
  return count % 2 === 1;
}

/**
 * Showcase: the newest open conversations of each showcase account (with
 * someone else, where possible) end with a message from the other person
 * that the showcase account has not read. Moves single messages between
 * threads to get the right sender last, so the total stays exact.
 */
function keepShowcaseUnread(threads: Thread[], counts: Map<Thread, number>, base: number): void {
  const accounts = new Set<WorldUser>();
  for (const thread of threads) {
    for (const user of [thread.conversation.client, thread.conversation.freelancer]) if (user.showcase) accounts.add(user);
  }
  for (const account of accounts) {
    const own = threads
      .filter((thread) => thread.unreadFor === null && !thread.closeAfter && (thread.conversation.client === account || thread.conversation.freelancer === account))
      .sort((a, b) => {
        const otherShowcase = (thread: Thread) => Number((thread.conversation.client === account ? thread.conversation.freelancer : thread.conversation.client).showcase);
        return otherShowcase(a) - otherShowcase(b) || b.start.getTime() - a.start.getTime();
      });
    for (const thread of own.slice(0, SHOWCASE_UNREAD_THREADS)) {
      const count = counts.get(thread) ?? 0;
      const wantClientLast = thread.conversation.freelancer === account;
      if (count > 0 && endsWithClient(count) !== wantClientLast) {
        const others = threads.filter((other) => other !== thread && other.unreadFor === null);
        const donor = count < thread.cap ? others.filter((other) => (counts.get(other) ?? 0) > base).sort((a, b) => (counts.get(b) ?? 0) - (counts.get(a) ?? 0))[0] : undefined;
        const taker = count > 1 ? others.sort((a, b) => (counts.get(a) ?? 0) - (counts.get(b) ?? 0))[0] : undefined;
        if (donor) {
          counts.set(donor, (counts.get(donor) ?? 0) - 1);
          counts.set(thread, count + 1);
        } else if (taker) {
          counts.set(taker, (counts.get(taker) ?? 0) + 1);
          counts.set(thread, count - 1);
        } else {
          continue;
        }
      }
      if ((counts.get(thread) ?? 0) > 0) thread.unreadFor = account;
    }
  }
}

function threadBodies(rng: Random, thread: Thread, count: number): string[] {
  const conversation = thread.conversation;
  const people = { clientFirstName: conversation.client.firstName, freelancerFirstName: conversation.freelancer.firstName };
  const contract = conversation.contract;
  if (contract) {
    return contractThread(
      rng,
      {
        ...people,
        category: contract.job.content,
        outcome: contractOutcome(contract),
        cancelledBy: contract.cancellation ? (contract.cancellation.by === contract.client ? "CLIENT" : "FREELANCER") : null,
        milestoneTitles: contract.milestones.map((milestone) => milestone.title),
      },
      count,
    );
  }
  const outcome = proposalOutcome(conversation.proposal) ?? "SUBMITTED";
  return proposalThread(rng, { ...people, category: conversation.job.content, outcome, deliverableNoun: conversation.job.template.deliverableNoun }, count);
}

/** Message times: the opening and middle before the outcome, the closing exchange after it. */
function userMessageTimes(rng: Random, thread: Thread, count: number): Date[] {
  if (count <= 0) return [];
  if (!thread.closeAfter) return spread(rng, thread.start, maxDate(thread.end, addMs(thread.start, count * SECOND_MS)), count);
  const closing = count <= 2 ? 0 : count % 2 === 0 ? 2 : 1;
  const mainCount = count - closing;
  const main = spread(rng, thread.start, maxDate(addMs(thread.closeAfter, -MINUTE_MS), addMs(thread.start, mainCount * SECOND_MS)), mainCount);
  if (closing === 0) return main;
  const lastMain = main[main.length - 1] ?? thread.start;
  const closeStart = maxDate(addMs(thread.closeAfter, 2 * SECOND_MS), addMs(lastMain, SECOND_MS));
  return [...main, ...spread(rng, closeStart, maxDate(thread.end, addMs(closeStart, closing * SECOND_MS)), closing)];
}

/**
 * Writes one thread's messages and replays the messaging service's read
 * rules: a sender has read everything before replying, each message raises
 * the other person's unread count, and a "new message" notification goes out
 * when that count goes from zero to one.
 */
function writeThread(rng: Random, ids: IdFactory, world: World, thread: Thread, count: number): WorldNotification[] {
  const conversation = thread.conversation;
  const { client, freelancer } = conversation;
  const latest = new Date(world.anchor.getTime() - LATEST_OFFSET_MS);
  const bodies = threadBodies(rng, thread, count);
  const times = userMessageTimes(rng, thread, bodies.length);
  const drafts: { at: Date; sender: WorldUser | null; body: string }[] = [
    ...bodies.map((body, index) => ({ at: minDate(times[index] ?? thread.start, latest), sender: index % 2 === 0 ? (client as WorldUser) : (freelancer as WorldUser), body })),
    ...thread.system.map((entry) => ({ at: minDate(entry.at, latest), sender: null, body: entry.body })),
  ].sort((a, b) => a.at.getTime() - b.at.getTime() || Number(a.sender !== null) - Number(b.sender !== null));

  const reads = new Map<WorldUser, Date>([
    [client, conversation.createdAt],
    [freelancer, conversation.createdAt],
  ]);
  const unread = new Map<WorldUser, number>([
    [client, 0],
    [freelancer, 0],
  ]);
  const pending = new Map<WorldUser, WorldNotification[]>([
    [client, []],
    [freelancer, []],
  ]);
  const notifications: WorldNotification[] = [];
  const conversationId = () => requireId(conversation).toHexString();
  let previous = conversation.createdAt;

  for (const draft of drafts) {
    const at = maxDate(draft.at, addMs(previous, SECOND_MS));
    previous = at;
    const message: WorldMessage = { id: ids.next(at), createdAt: at, conversation, kind: draft.sender ? "USER" : "SYSTEM", sender: draft.sender, body: draft.body };
    conversation.messages.push(message);
    world.messages.push(message);
    const sender = draft.sender;
    if (!sender) continue;
    const recipient: WorldUser = sender === client ? freelancer : client;
    // The sender opened the conversation just before replying: their message notifications are read.
    const openedAt = maxDate(addMs(at, -rng.float(1, 20) * MINUTE_MS), reads.get(sender) ?? conversation.createdAt);
    for (const entry of pending.get(sender) ?? []) entry.readAt = maxDate(openedAt, addMs(entry.createdAt, SECOND_MS));
    pending.set(sender, []);
    reads.set(sender, at);
    unread.set(sender, 0);
    const count = (unread.get(recipient) ?? 0) + 1;
    unread.set(recipient, count);
    if (count !== 1) continue;
    const entry = notification(
      recipient,
      "MESSAGE_RECEIVED",
      at,
      `New message from ${sender.fullName}`,
      messagePreview(draft.body),
      () => `${recipient.role === "CLIENT" ? "/client/messages" : "/dashboard/messages"}?c=${conversationId()}`,
      () => ({ conversationId: conversationId() }),
    );
    entry.readFixed = true;
    pending.get(recipient)?.push(entry);
    notifications.push(entry);
  }

  // The recipient of the last message may or may not have opened it yet.
  const lastUser = [...conversation.messages].reverse().find((message) => message.kind === "USER");
  if (lastUser?.sender) {
    const recipient: WorldUser = lastUser.sender === client ? freelancer : client;
    const ageDays = (world.anchor.getTime() - lastUser.createdAt.getTime()) / DAY_MS;
    const opened = rng.chance(ageDays > 3 ? 0.85 : 0.45);
    if (opened && thread.unreadFor !== recipient) {
      const readAt = minDate(addMs(lastUser.createdAt, rng.float(5, 24 * 60) * MINUTE_MS), latest);
      if (readAt.getTime() > lastUser.createdAt.getTime()) {
        reads.set(recipient, maxDate(reads.get(recipient) ?? readAt, readAt));
        unread.set(recipient, 0);
        for (const entry of pending.get(recipient) ?? []) entry.readAt = maxDate(readAt, addMs(entry.createdAt, SECOND_MS));
        pending.set(recipient, []);
      }
    }
  }

  conversation.reads = [client, freelancer].map((user) => ({ user, lastReadAt: reads.get(user) ?? conversation.createdAt }));
  conversation.unread = [client, freelancer].map((user) => ({ user, count: unread.get(user) ?? 0 }));
  const lastMessage = conversation.messages[conversation.messages.length - 1];
  conversation.updatedAt = maxDate(lastMessage?.createdAt ?? conversation.createdAt, ...conversation.reads.map((read) => read.lastReadAt));
  world.conversations.push(conversation);
  return notifications;
}
