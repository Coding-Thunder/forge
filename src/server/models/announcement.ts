import "server-only";
import { Schema, type HydratedDocument, type Types } from "mongoose";
import {
  ANNOUNCEMENT_AUDIENCES,
  ANNOUNCEMENT_LEVELS,
  type AnnouncementAudience,
  type AnnouncementLevel,
} from "@/lib/domain/enums";
import { LIMITS } from "@/lib/domain/limits";
import { registerModel, type TimestampAttrs } from "./_shared";
import { requiredRef } from "./_fields";

/**
 * announcements: banners admins publish to everyone, freelancers or clients
 * (not demo data). Owner: F8 (admin), read side in
 * services/announcements/read.ts. Shown while `isActive`, after `startsAt`
 * and before `endsAt` (when set).
 *
 * Referential policy: deactivated or deleted by admins; nothing references
 * them.
 */

export interface AnnouncementAttrs extends TimestampAttrs {
  title: string;
  body: string;
  audience: AnnouncementAudience;
  level: AnnouncementLevel;
  startsAt: Date;
  endsAt?: Date | null;
  isActive: boolean;
  createdBy: Types.ObjectId;
}

export type AnnouncementDocument = HydratedDocument<AnnouncementAttrs>;

const announcementSchema = new Schema<AnnouncementAttrs>(
  {
    title: { type: String, required: true, trim: true, maxlength: LIMITS.announcement.titleMax },
    body: { type: String, required: true, trim: true, maxlength: LIMITS.announcement.bodyMax },
    audience: { type: String, enum: ANNOUNCEMENT_AUDIENCES, default: "ALL" },
    level: { type: String, enum: ANNOUNCEMENT_LEVELS, default: "INFO" },
    startsAt: { type: Date, required: true, default: Date.now },
    endsAt: { type: Date, default: null },
    isActive: { type: Boolean, default: true },
    createdBy: requiredRef("User"),
  },
  { collection: "announcements", timestamps: true },
);

announcementSchema.pre("validate", function checkWindow() {
  if (this.endsAt && this.endsAt.getTime() <= this.startsAt.getTime()) {
    this.invalidate("endsAt", "The end time must be after the start time.", this.endsAt);
  }
});

announcementSchema.index({ isActive: 1, startsAt: -1 });

export const AnnouncementModel = registerModel<AnnouncementAttrs>("Announcement", announcementSchema);
