import "server-only";
import { Schema, type HydratedDocument } from "mongoose";
import { registerModel, type TimestampAttrs } from "./_shared";
import { wholeNumber } from "./_fields";

/**
 * counters: named sequences (`_id` is the name, e.g. "invoice-2026").
 * Incremented atomically by `nextSequence()` in services/counters.ts; never
 * written directly.
 */

export interface CounterAttrs extends TimestampAttrs {
  _id: string;
  seq: number;
}

export type CounterDocument = HydratedDocument<CounterAttrs>;

const counterSchema = new Schema<CounterAttrs>(
  {
    _id: { type: String, required: true, trim: true, maxlength: 100 },
    seq: { type: Number, default: 0, min: 0, validate: wholeNumber },
  },
  { collection: "counters", timestamps: true },
);

export const CounterModel = registerModel<CounterAttrs>("Counter", counterSchema);
