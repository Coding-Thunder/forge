import { z } from "zod";
import { DISPUTE_OUTCOMES, DISPUTE_REASONS } from "@/lib/domain/enums";
import { LIMITS } from "@/lib/domain/limits";
import { objectIdSchema, trimmedString } from "@/lib/validation/common";

/**
 * Dispute schemas (F5): a party opens a dispute on an active contract and
 * adds evidence; the FORGE team reviews it, keeps notes and records an
 * outcome. Isomorphic.
 */

const D = LIMITS.dispute;

export const DISPUTE_DESCRIPTION_MIN = 30;
export const DISPUTE_DESCRIPTION_MAX = D.descriptionMax;
export const DISPUTE_EVIDENCE_MAX = D.evidenceMax;
export const DISPUTE_NOTE_MAX = D.noteMax;
export const DISPUTE_RESOLUTION_NOTE_MIN = 10;
export const DISPUTE_RESOLUTION_NOTE_MAX = D.resolutionNoteMax;

const evidenceIds = z
  .array(objectIdSchema)
  .max(DISPUTE_EVIDENCE_MAX, `Attach at most ${DISPUTE_EVIDENCE_MAX} files.`)
  .transform((ids) => [...new Set(ids)]);

/** An optional milestone id: empty input becomes `null`. */
const optionalMilestoneId = z
  .union([objectIdSchema, z.literal(""), z.null()])
  .optional()
  .transform((value) => (value ? value : null));

export const openDisputeSchema = z.object({
  contractId: objectIdSchema,
  milestoneId: optionalMilestoneId,
  reason: z.enum(DISPUTE_REASONS, "Choose a reason."),
  description: trimmedString(DISPUTE_DESCRIPTION_MIN, DISPUTE_DESCRIPTION_MAX),
  evidence: evidenceIds.default([]),
});
export type OpenDisputeInput = z.input<typeof openDisputeSchema>;
export type OpenDisputeValues = z.output<typeof openDisputeSchema>;

export const addDisputeEvidenceSchema = z.object({
  disputeId: objectIdSchema,
  evidence: z
    .array(objectIdSchema)
    .min(1, "Attach at least one file.")
    .max(DISPUTE_EVIDENCE_MAX, `Attach at most ${DISPUTE_EVIDENCE_MAX} files.`)
    .transform((ids) => [...new Set(ids)]),
});
export type AddDisputeEvidenceInput = z.input<typeof addDisputeEvidenceSchema>;
export type AddDisputeEvidenceValues = z.output<typeof addDisputeEvidenceSchema>;

export const disputeIdSchema = z.object({ disputeId: objectIdSchema });
export type DisputeIdInput = z.input<typeof disputeIdSchema>;

export const addDisputeNoteSchema = z.object({
  disputeId: objectIdSchema,
  body: trimmedString(1, DISPUTE_NOTE_MAX),
});
export type AddDisputeNoteInput = z.input<typeof addDisputeNoteSchema>;

export const resolveDisputeSchema = z.object({
  disputeId: objectIdSchema,
  outcome: z.enum(DISPUTE_OUTCOMES, "Choose an outcome."),
  note: trimmedString(DISPUTE_RESOLUTION_NOTE_MIN, DISPUTE_RESOLUTION_NOTE_MAX),
});
export type ResolveDisputeInput = z.input<typeof resolveDisputeSchema>;
export type ResolveDisputeValues = z.output<typeof resolveDisputeSchema>;
