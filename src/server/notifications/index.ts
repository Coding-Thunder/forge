import "server-only";
import type { Route } from "next";
import type { ClientSession } from "mongoose";
import { absoluteUrl } from "@/lib/env";
import type { EmailCategory, NotificationType } from "@/lib/domain/enums";
import { pageSkip, paginated, type PageParams, type Paginated } from "@/lib/pagination";
import type { Actor, Viewer } from "@/server/auth/viewer";
import { connectDB } from "@/server/db/connect";
import { isObjectIdString, toIso, toIsoOrNull, toObjectId } from "@/server/db/dto";
import { emailTemplates, queueEmail, sendEmail } from "@/server/email";
import { ReadOnlyError } from "@/server/errors";
import { logger } from "@/server/logger";
import { NotificationModel, type NotificationAttrs } from "@/server/models/notification";
import { UserModel, type NotificationPrefs } from "@/server/models/user";

/**
 * In-app notifications and their optional email copies (docs/ARCHITECTURE.md §19).
 *
 * - `notify()` stores the notification (inside the caller's transaction when
 *   `session` is given) and, when `email` is set, emails the user unless
 *   their notification preferences say no or the user is a demo account.
 *   With a transaction the email is sent only after it commits.
 * - Reads take the Viewer; during a support view they show the viewed user's
 *   notifications. Nothing is marked read during a support view.
 */

export interface NotificationDTO {
  id: string;
  type: NotificationType;
  title: string;
  body: string;
  link: string | null;
  readAt: string | null;
  createdAt: string;
  isDemo: boolean;
  data: Record<string, unknown> | null;
}

export interface NotificationSummary {
  unreadCount: number;
  latest: NotificationDTO[];
}

export interface NotifyInput {
  userId: string;
  type: NotificationType;
  title: string;
  body: string;
  link?: Route | string;
  data?: Record<string, unknown>;
  /** Defaults to the recipient's own `isDemo`. */
  isDemo?: boolean;
  email?: { subject: string; category: EmailCategory } | false;
  session?: ClientSession | null;
}

const TITLE_MAX = 200;
const BODY_MAX = 2000;
const SUMMARY_LATEST = 5;

/** Email categories that follow a user preference; the others are always sent. */
const PREFERENCE_FOR_CATEGORY: Partial<Record<EmailCategory, keyof NotificationPrefs>> = {
  MESSAGES: "emailMessages",
  PROPOSALS: "emailProposals",
  CONTRACTS: "emailContracts",
};

/** Accepts internal paths only ("/client/contracts/abc"); anything else is dropped. */
export function internalLink(link: string | null | undefined): string | null {
  if (!link) return null;
  const value = link.trim();
  if (!value.startsWith("/") || value.startsWith("//") || value.includes("\\") || value.length > 2048) return null;
  if (/[\u0000-\u001f\u007f]/.test(value)) return null;
  return value;
}

type LeanNotification = NotificationAttrs & { _id: { toHexString(): string } };

export function toNotificationDTO(doc: LeanNotification): NotificationDTO {
  return {
    id: doc._id.toHexString(),
    type: doc.type,
    title: doc.title,
    body: doc.body,
    link: doc.link ?? null,
    readAt: toIsoOrNull(doc.readAt ?? null),
    createdAt: toIso(doc.createdAt),
    isDemo: Boolean(doc.isDemo),
    data: doc.data ?? null,
  };
}

function wantsEmail(prefs: Partial<NotificationPrefs> | undefined, category: EmailCategory): boolean {
  const key = PREFERENCE_FOR_CATEGORY[category];
  if (!key) return true;
  return prefs?.[key] !== false;
}

export async function notify(input: NotifyInput): Promise<void> {
  if (!isObjectIdString(input.userId)) throw new Error("notify: userId must be an ObjectId string");
  await connectDB();
  const recipient = await UserModel.findById(input.userId)
    .select({ email: 1, fullName: 1, isDemo: 1, notificationPrefs: 1, deletedAt: 1 })
    .lean();
  if (!recipient || recipient.deletedAt) {
    logger.warn("notifications.recipient_missing", { userId: input.userId, type: input.type });
    return;
  }

  const link = internalLink(input.link ?? null);
  const isDemo = input.isDemo ?? Boolean(recipient.isDemo);
  const doc = {
    user: toObjectId(input.userId),
    type: input.type,
    title: input.title.trim().slice(0, TITLE_MAX),
    body: input.body.trim().slice(0, BODY_MAX),
    link,
    data: input.data ?? null,
    isDemo,
  };
  if (input.session) await NotificationModel.create([doc], { session: input.session });
  else await NotificationModel.create(doc);

  if (!input.email) return;
  if (isDemo || recipient.isDemo) return;
  if (!wantsEmail(recipient.notificationPrefs, input.email.category)) return;

  const message = emailTemplates.notification({
    name: recipient.fullName,
    title: doc.title,
    body: doc.body,
    url: link ? absoluteUrl(link) : null,
    subject: input.email.subject,
  });
  const email = { to: recipient.email, ...message, category: input.email.category };
  if (input.session) await queueEmail(email, input.session);
  else await sendEmail(email);
}

export async function listNotifications(
  viewer: Viewer,
  params: PageParams & { unreadOnly?: boolean },
): Promise<Paginated<NotificationDTO>> {
  await connectDB();
  const filter = { user: toObjectId(viewer.id), ...(params.unreadOnly ? { readAt: null } : {}) };
  const [items, total] = await Promise.all([
    NotificationModel.find(filter).sort({ createdAt: -1, _id: -1 }).skip(pageSkip(params)).limit(params.pageSize).lean(),
    NotificationModel.countDocuments(filter),
  ]);
  return paginated(items.map(toNotificationDTO), total, params);
}

export async function getNotificationSummary(viewer: Viewer): Promise<NotificationSummary> {
  await connectDB();
  const user = toObjectId(viewer.id);
  const [unreadCount, latest] = await Promise.all([
    NotificationModel.countDocuments({ user, readAt: null }),
    NotificationModel.find({ user }).sort({ createdAt: -1, _id: -1 }).limit(SUMMARY_LATEST).lean(),
  ]);
  return { unreadCount, latest: latest.map(toNotificationDTO) };
}

/** Marks the actor's own notifications read. Returns how many changed. */
export async function markNotificationsRead(actor: Actor, ids: string[] | "all"): Promise<number> {
  if (actor.supportView) throw new ReadOnlyError();
  await connectDB();
  const user = toObjectId(actor.id);
  const now = new Date();
  if (ids === "all") {
    const result = await NotificationModel.updateMany({ user, readAt: null }, { $set: { readAt: now } });
    return result.modifiedCount;
  }
  const objectIds = ids.filter(isObjectIdString).map(toObjectId);
  if (objectIds.length === 0) return 0;
  const result = await NotificationModel.updateMany({ user, readAt: null, _id: { $in: objectIds } }, { $set: { readAt: now } });
  return result.modifiedCount;
}
