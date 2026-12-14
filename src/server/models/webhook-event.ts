import "server-only";
import { Schema, type HydratedDocument } from "mongoose";
import {
  WEBHOOK_EVENT_STATUSES,
  WEBHOOK_PROVIDERS,
  type WebhookEventStatus,
  type WebhookProvider,
} from "@/lib/domain/enums";
import { LIMITS } from "@/lib/domain/limits";
import { registerModel, type TimestampAttrs } from "./_shared";

/**
 * webhookEvents: received provider webhooks, deduplicated on `eventId`
 * (Razorpay's `x-razorpay-event-id`). Owner: F7. `status` stays null until the
 * event has been handled. Only a hash of the payload is stored.
 *
 * Referential policy: kept for audit; not demo data.
 */

export interface WebhookEventAttrs extends TimestampAttrs {
  provider: WebhookProvider;
  eventId: string;
  event: string;
  receivedAt: Date;
  processedAt?: Date | null;
  status?: WebhookEventStatus | null;
  error?: string | null;
  payloadHash: string;
}

export type WebhookEventDocument = HydratedDocument<WebhookEventAttrs>;

const L = LIMITS.webhookEvent;

const webhookEventSchema = new Schema<WebhookEventAttrs>(
  {
    provider: { type: String, enum: WEBHOOK_PROVIDERS, required: true, default: "RAZORPAY" },
    eventId: { type: String, required: true, trim: true, maxlength: L.eventIdMax },
    event: { type: String, required: true, trim: true, maxlength: L.eventMax },
    receivedAt: { type: Date, required: true, default: Date.now },
    processedAt: { type: Date, default: null },
    status: { type: String, enum: WEBHOOK_EVENT_STATUSES, default: null },
    error: { type: String, default: null, maxlength: L.errorMax },
    payloadHash: { type: String, required: true, trim: true, maxlength: L.payloadHashMax },
  },
  { collection: "webhookEvents", timestamps: true },
);

webhookEventSchema.index({ eventId: 1 }, { unique: true });
webhookEventSchema.index({ receivedAt: -1 });

export const WebhookEventModel = registerModel<WebhookEventAttrs>("WebhookEvent", webhookEventSchema);
