import "server-only";
import { Schema, type HydratedDocument, type Types } from "mongoose";
import { NOTIFICATION_TYPES, type NotificationType } from "@/lib/domain/enums";
import { demoFields, registerModel, type DemoAttrs, type TimestampAttrs } from "./_shared";

/**
 * notifications: in-app notifications for one user. Created only through
 * `notify()` (src/server/notifications). `link` is an internal path.
 *
 * Referential cleanup: notifications are deleted with their user; the demo
 * reset deletes notifications with `isDemo: true` (notifications about demo
 * entities are created with `isDemo: true`).
 *
 * Owner: A2 (auth and platform core).
 */

export interface NotificationAttrs extends DemoAttrs, TimestampAttrs {
  user: Types.ObjectId;
  type: NotificationType;
  title: string;
  body: string;
  link?: string | null;
  readAt?: Date | null;
  data?: Record<string, unknown> | null;
}

export type NotificationDocument = HydratedDocument<NotificationAttrs>;

const notificationSchema = new Schema<NotificationAttrs>(
  {
    user: { type: Schema.Types.ObjectId, ref: "User", required: true },
    type: { type: String, enum: NOTIFICATION_TYPES, required: true },
    title: { type: String, required: true, trim: true, maxlength: 200 },
    body: { type: String, required: true, trim: true, maxlength: 2000 },
    link: { type: String, default: null, maxlength: 2048 },
    readAt: { type: Date, default: null },
    data: { type: Schema.Types.Mixed, default: null },
    ...demoFields,
  },
  { collection: "notifications", timestamps: true },
);

notificationSchema.index({ user: 1, readAt: 1, createdAt: -1 });
notificationSchema.index({ user: 1, createdAt: -1 });

export const NotificationModel = registerModel<NotificationAttrs>("Notification", notificationSchema);
