import "server-only";
import type { AnnouncementAudience, AnnouncementLevel } from "@/lib/domain/enums";
import type { PageParams, Paginated } from "@/lib/pagination";
import { istDateTimeToDate, type AnnouncementFormValues } from "@/lib/validation/admin";
import { recordAudit } from "@/server/audit";
import { can } from "@/server/auth/rbac";
import type { Actor, Viewer } from "@/server/auth/viewer";
import { connectDB } from "@/server/db/connect";
import { isObjectIdString, toIso, toIsoOrNull, toObjectId } from "@/server/db/dto";
import { paginateModel, type LeanDocument } from "@/server/db/pagination";
import { withTransaction } from "@/server/db/transaction";
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from "@/server/errors";
import { AnnouncementModel, type AnnouncementAttrs } from "@/server/models/announcement";
import { UserModel } from "@/server/models/user";
import { invalidateAnnouncementsCache } from "./read";

/**
 * Announcement writes (F8, admin.announcements.manage). Banners show to their
 * audience between `startsAt` and `endsAt` while active. Every write is
 * audited and clears the "announcements:" cache.
 */

type LeanAnnouncement = LeanDocument<AnnouncementAttrs>;

export type AnnouncementState = "scheduled" | "live" | "ended" | "inactive";

export interface AdminAnnouncementDTO {
  id: string;
  title: string;
  body: string;
  audience: AnnouncementAudience;
  level: AnnouncementLevel;
  startsAt: string;
  endsAt: string | null;
  isActive: boolean;
  state: AnnouncementState;
  createdByName: string | null;
  createdAt: string;
  updatedAt: string;
}

function assertAnnouncementsAdmin(viewer: Pick<Viewer, "role">): void {
  if (!can(viewer.role, "admin.announcements.manage")) throw new ForbiddenError();
}

export function announcementState(doc: Pick<AnnouncementAttrs, "isActive" | "startsAt" | "endsAt">, now: Date = new Date()): AnnouncementState {
  if (!doc.isActive) return "inactive";
  if (doc.startsAt > now) return "scheduled";
  if (doc.endsAt && doc.endsAt <= now) return "ended";
  return "live";
}

export async function listAdminAnnouncements(
  viewer: Pick<Viewer, "role">,
  params: PageParams,
): Promise<Paginated<AdminAnnouncementDTO>> {
  assertAnnouncementsAdmin(viewer);
  const now = new Date();
  const page = await paginateModel(AnnouncementModel, {}, { params, sort: { startsAt: -1 }, map: (doc) => doc });
  const creators = await UserModel.find({ _id: { $in: page.items.map((doc) => doc.createdBy) } })
    .select({ fullName: 1 })
    .lean();
  const names = new Map(creators.map((user) => [user._id.toHexString(), user.fullName]));
  return {
    ...page,
    items: page.items.map((doc) => ({
      id: doc._id.toHexString(),
      title: doc.title,
      body: doc.body,
      audience: doc.audience,
      level: doc.level,
      startsAt: toIso(doc.startsAt),
      endsAt: toIsoOrNull(doc.endsAt),
      isActive: doc.isActive,
      state: announcementState(doc, now),
      createdByName: names.get(doc.createdBy.toHexString()) ?? null,
      createdAt: toIso(doc.createdAt),
      updatedAt: toIso(doc.updatedAt),
    })),
  };
}

function datesFrom(values: AnnouncementFormValues): { startsAt: Date; endsAt: Date | null } {
  const startsAt = istDateTimeToDate(values.startsAt);
  const endsAt = values.endsAt ? istDateTimeToDate(values.endsAt) : null;
  if (!startsAt) throw new ValidationError(undefined, { startsAt: ["Choose a date and time."] });
  if (values.endsAt && !endsAt) throw new ValidationError(undefined, { endsAt: ["Choose a date and time, or leave it empty."] });
  if (endsAt && endsAt <= startsAt) throw new ValidationError(undefined, { endsAt: ["The end must be after the start."] });
  return { startsAt, endsAt };
}

async function loadAnnouncement(announcementId: string): Promise<LeanAnnouncement> {
  if (!isObjectIdString(announcementId)) throw new NotFoundError("Announcement not found.");
  await connectDB();
  const doc = await AnnouncementModel.findById(toObjectId(announcementId)).lean<LeanAnnouncement>();
  if (!doc) throw new NotFoundError("Announcement not found.");
  return doc;
}

export async function createAnnouncement(actor: Actor, values: AnnouncementFormValues): Promise<{ id: string }> {
  assertAnnouncementsAdmin(actor);
  const { startsAt, endsAt } = datesFrom(values);
  await connectDB();
  const id = await withTransaction(async (session) => {
    const [doc] = await AnnouncementModel.create(
      [
        {
          title: values.title,
          body: values.body,
          audience: values.audience,
          level: values.level,
          startsAt,
          endsAt,
          isActive: values.isActive,
          createdBy: toObjectId(actor.id),
        },
      ],
      { session },
    );
    await recordAudit({
      actor,
      action: "announcement.created",
      targetType: "announcement",
      targetId: doc._id.toHexString(),
      metadata: { title: values.title, audience: values.audience, level: values.level, isActive: values.isActive },
      session,
    });
    return doc._id.toHexString();
  });
  invalidateAnnouncementsCache();
  return { id };
}

export async function updateAnnouncement(
  actor: Actor,
  values: AnnouncementFormValues & { announcementId: string },
): Promise<{ id: string }> {
  assertAnnouncementsAdmin(actor);
  const existing = await loadAnnouncement(values.announcementId);
  const { startsAt, endsAt } = datesFrom(values);
  await withTransaction(async (session) => {
    const updated = await AnnouncementModel.findOneAndUpdate(
      { _id: existing._id, updatedAt: existing.updatedAt },
      {
        $set: {
          title: values.title,
          body: values.body,
          audience: values.audience,
          level: values.level,
          startsAt,
          endsAt,
          isActive: values.isActive,
        },
      },
      { returnDocument: "after", session, runValidators: true },
    ).lean();
    if (!updated) throw new ConflictError("This announcement was just changed by someone else. Refresh the page and try again.");
    await recordAudit({
      actor,
      action: "announcement.updated",
      targetType: "announcement",
      targetId: existing._id.toHexString(),
      metadata: { title: values.title, audience: values.audience, level: values.level, isActive: values.isActive },
      session,
    });
  });
  invalidateAnnouncementsCache();
  return { id: values.announcementId };
}

export async function setAnnouncementActive(actor: Actor, input: { announcementId: string; isActive: boolean }): Promise<void> {
  assertAnnouncementsAdmin(actor);
  const existing = await loadAnnouncement(input.announcementId);
  if (existing.isActive === input.isActive) {
    throw new ConflictError(input.isActive ? "This announcement is already active." : "This announcement is already turned off.");
  }
  await withTransaction(async (session) => {
    const updated = await AnnouncementModel.findOneAndUpdate(
      { _id: existing._id, isActive: !input.isActive },
      { $set: { isActive: input.isActive } },
      { returnDocument: "after", session },
    ).lean();
    if (!updated) throw new ConflictError("This announcement was just changed. Refresh the page and try again.");
    await recordAudit({
      actor,
      action: input.isActive ? "announcement.activated" : "announcement.deactivated",
      targetType: "announcement",
      targetId: existing._id.toHexString(),
      metadata: { title: existing.title },
      session,
    });
  });
  invalidateAnnouncementsCache();
}

export async function deleteAnnouncement(actor: Actor, announcementId: string): Promise<void> {
  assertAnnouncementsAdmin(actor);
  const existing = await loadAnnouncement(announcementId);
  await withTransaction(async (session) => {
    const deleted = await AnnouncementModel.findOneAndDelete({ _id: existing._id }, { session }).lean();
    if (!deleted) throw new ConflictError("This announcement was already deleted.");
    await recordAudit({
      actor,
      action: "announcement.deleted",
      targetType: "announcement",
      targetId: existing._id.toHexString(),
      metadata: { title: existing.title, audience: existing.audience },
      session,
    });
  });
  invalidateAnnouncementsCache();
}
