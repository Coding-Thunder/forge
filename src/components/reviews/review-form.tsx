"use client";

import { useId, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { zodResolver } from "@hookform/resolvers/zod";
import { StarIcon } from "lucide-react";
import { useController, useForm, type Control } from "react-hook-form";
import { handleActionResult } from "@/components/forms/action-feedback";
import { TextareaField } from "@/components/forms/fields";
import { FormRootError } from "@/components/forms/form-root-error";
import { SubmitButton } from "@/components/forms/submit-button";
import { useViewer } from "@/components/layout/viewer-provider";
import { FieldDescription, FieldError, FieldLegend, FieldSet } from "@/components/ui/field";
import { cn } from "@/lib/utils";
import {
  RATING_MAX,
  RATING_MIN,
  REVIEW_COMMENT_MAX,
  createReviewSchema,
  type CreateReviewInput,
  type CreateReviewValues,
} from "@/lib/validation/reviews";
import { createReviewAction } from "@/server/actions/reviews";

const RATING_WORDS: Record<number, string> = {
  1: "Very poor",
  2: "Poor",
  3: "Okay",
  4: "Good",
  5: "Excellent",
};

const STARS = Array.from({ length: RATING_MAX - RATING_MIN + 1 }, (_, index) => RATING_MIN + index);

/** Five radio buttons drawn as stars: arrow keys move between them, the label names the count. */
function RatingInput({ control, disabled }: { control: Control<CreateReviewInput, unknown, CreateReviewValues>; disabled: boolean }) {
  const id = useId();
  const [hovered, setHovered] = useState<number | null>(null);
  const { field, fieldState } = useController({ control, name: "rating", disabled });
  const selected = Number(field.value) || 0;
  const shown = hovered ?? selected;
  const errorId = `${id}-error`;
  const descriptionId = `${id}-description`;

  return (
    <FieldSet data-invalid={fieldState.invalid} className="gap-1.5">
      <FieldLegend variant="label" className="type-label mb-0">
        Rating
      </FieldLegend>
      <div className="flex items-center gap-1" onMouseLeave={() => setHovered(null)}>
        {STARS.map((value) => (
          <label
            key={value}
            onMouseEnter={() => (field.disabled ? undefined : setHovered(value))}
            className={cn(
              "rounded-md p-0.5 focus-within:ring-3 focus-within:ring-ring/50",
              field.disabled ? "cursor-not-allowed opacity-60" : "cursor-pointer",
            )}
          >
            <input
              type="radio"
              name={field.name}
              value={String(value)}
              checked={selected === value}
              disabled={field.disabled}
              onChange={() => field.onChange(String(value))}
              onBlur={field.onBlur}
              ref={value === RATING_MIN ? field.ref : undefined}
              aria-describedby={fieldState.error ? `${descriptionId} ${errorId}` : descriptionId}
              className="sr-only"
            />
            <StarIcon
              aria-hidden
              className={cn("size-7 transition-colors", value <= shown ? "fill-primary text-primary" : "fill-transparent text-muted-foreground/40")}
            />
            <span className="sr-only">
              {value} {value === 1 ? "star" : "stars"}, {RATING_WORDS[value]?.toLowerCase()}
            </span>
          </label>
        ))}
        <span aria-hidden className="ml-2 type-label font-normal text-muted-foreground">
          {shown > 0 ? RATING_WORDS[shown] : ""}
        </span>
      </div>
      <FieldDescription id={descriptionId} className="type-caption">
        From 1 star (very poor) to 5 stars (excellent).
      </FieldDescription>
      <FieldError id={errorId} errors={fieldState.error ? [fieldState.error] : undefined} className="type-caption" />
    </FieldSet>
  );
}

export interface ReviewFormProps {
  contractId: string;
  /** The person being reviewed. */
  otherPartyName: string;
  /** Their side of the contract: freelancer reviews appear on the public profile. */
  reviewing: "CLIENT" | "FREELANCER";
}

/** A star rating and an optional comment, published once per contract and party. */
export function ReviewForm({ contractId, otherPartyName, reviewing }: ReviewFormProps) {
  const router = useRouter();
  const { viewer, readOnly } = useViewer();
  const [isPending, startTransition] = useTransition();
  const form = useForm<CreateReviewInput, unknown, CreateReviewValues>({
    resolver: zodResolver(createReviewSchema),
    defaultValues: { contractId, rating: "", comment: "" },
  });

  const onValid = () =>
    startTransition(async () => {
      const result = await createReviewAction(form.getValues());
      if (handleActionResult(result, { form })) router.refresh();
    });

  return (
    <form onSubmit={form.handleSubmit(onValid)} noValidate className="space-y-4">
      <RatingInput control={form.control} disabled={readOnly} />
      {viewer?.isDemo ? (
        // Every visitor shares the sample accounts, so their reviews never add text to a public page (§17).
        <p className="type-caption text-muted-foreground">This is a sample account in FORGE&apos;s simulated marketplace, so its reviews carry a star rating only.</p>
      ) : (
        <TextareaField
          control={form.control}
          name="comment"
          label="Comment"
          optional
          description={
            reviewing === "FREELANCER"
              ? `What was it like to work with ${otherPartyName}? Your review appears on their public profile and counts toward their rating.`
              : `What was it like to work with ${otherPartyName}? Your review counts toward their rating as a client.`
          }
          rows={4}
          maxLength={REVIEW_COMMENT_MAX}
          disabled={readOnly}
        />
      )}
      <FormRootError control={form.control} />
      <div className="flex justify-end">
        <SubmitButton pending={isPending} pendingLabel="Publishing">
          Publish review
        </SubmitButton>
      </div>
    </form>
  );
}
