"use client";

import { useId, useTransition } from "react";
import type { Route } from "next";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { zodResolver } from "@hookform/resolvers/zod";
import { PlusIcon, Trash2Icon } from "lucide-react";
import { useFieldArray, useForm, useFormState, useWatch, type Control } from "react-hook-form";
import { handleActionResult } from "@/components/forms/action-feedback";
import { DateField, MoneyField, TextareaField, TextField } from "@/components/forms/fields";
import { FormRootError } from "@/components/forms/form-root-error";
import { SubmitButton } from "@/components/forms/submit-button";
import { toRoute } from "@/components/layout/nav";
import { useViewer } from "@/components/layout/viewer-provider";
import { Section } from "@/components/shared/section";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldError, FieldGroup, FieldTitle } from "@/components/ui/field";
import { CONTRACT_TYPE_LABELS, type ContractType } from "@/lib/domain/enums";
import { formatMoney, moneyRupeesSchema } from "@/lib/money";
import { cn } from "@/lib/utils";
import {
  CONTRACT_TERMS_MAX,
  CONTRACT_TERMS_MIN,
  CONTRACT_TITLE_MAX,
  createContractSchema,
  type CreateContractFormValues,
  type CreateContractInput,
} from "@/lib/validation/contracts";
import { CONTRACT_MILESTONES_MAX, MILESTONE_DESCRIPTION_MAX, MILESTONE_TITLE_MAX } from "@/lib/validation/milestones";
import { createContractAction } from "@/server/actions/contracts";
import { contractTypeNote } from "./copy";

type HireControl = Control<CreateContractFormValues, unknown, CreateContractInput>;

/** Paise for a typed rupee amount, or null while it is empty or invalid. */
function paiseOf(value: unknown): number | null {
  if (typeof value !== "string" && typeof value !== "number") return null;
  if (typeof value === "string" && value.trim() === "") return null;
  const parsed = moneyRupeesSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

/** The milestones' running total against the contract amount (fixed price) or the rate (hourly). */
function MilestoneTotal({ control, type, onUseTotal }: { control: HireControl; type: ContractType; onUseTotal: (rupees: string) => void }) {
  const amountInput = useWatch({ control, name: "amount" });
  const milestones = useWatch({ control, name: "milestones" });
  const amounts = (milestones ?? []).map((milestone) => paiseOf(milestone?.amount));
  const total = amounts.reduce<number>((sum, value) => sum + (value ?? 0), 0);
  const missing = amounts.filter((value) => value === null).length;
  const amount = paiseOf(amountInput);

  if (type === "HOURLY") {
    return (
      <div className="rounded-md border bg-muted/30 p-3 text-sm" aria-live="polite">
        <p>
          Billing periods total <span className="type-figure font-medium">{formatMoney(total)}</span>
          {amount !== null ? ` at ${formatMoney(amount)} an hour` : ""}.
        </p>
        <p className="type-caption text-muted-foreground">
          Each period&apos;s amount is the hours expected for it times the hourly rate. You can add periods later.
        </p>
      </div>
    );
  }

  const difference = amount === null ? null : amount - total;
  let status: { text: string; tone: "ok" | "warn" };
  if (amount === null) status = { text: "Enter the contract amount to compare.", tone: "warn" };
  else if (missing > 0) status = { text: `Enter an amount for every milestone (${missing} missing).`, tone: "warn" };
  else if (difference === 0) status = { text: "Matches the contract amount.", tone: "ok" };
  else if (difference !== null && difference > 0) status = { text: `${formatMoney(difference)} left to assign to milestones.`, tone: "warn" };
  else status = { text: `${formatMoney(Math.abs(difference ?? 0))} more than the contract amount.`, tone: "warn" };

  return (
    <div
      className={cn("flex flex-col gap-2 rounded-md border p-3 text-sm sm:flex-row sm:items-center sm:justify-between", status.tone === "ok" ? "border-success/30 bg-success-soft" : "bg-muted/30")}
      aria-live="polite"
    >
      <div>
        <p>
          Milestones total <span className="type-figure font-medium">{formatMoney(total)}</span>
          {amount !== null ? (
            <>
              {" "}
              of <span className="type-figure font-medium">{formatMoney(amount)}</span>
            </>
          ) : null}
        </p>
        <p className="type-caption text-muted-foreground">{status.text}</p>
      </div>
      {missing === 0 && total > 0 && difference !== 0 ? (
        <Button type="button" variant="outline" size="sm" onClick={() => onUseTotal(String(total / 100))}>
          Use {formatMoney(total)} as the contract amount
        </Button>
      ) : null}
    </div>
  );
}

/** The array-level error (milestone sum, count) under the milestone list. */
function MilestonesError({ control }: { control: HireControl }) {
  const { errors } = useFormState({ control, name: "milestones" });
  const message = errors.milestones?.root?.message ?? errors.milestones?.message;
  if (!message) return null;
  return (
    <p role="alert" className="text-sm text-destructive">
      {message}
    </p>
  );
}

/** The contract type has no input (it comes from the job); a server error about it shows here. */
function ContractTypeError({ control }: { control: HireControl }) {
  const { errors } = useFormState({ control, name: "type" });
  if (!errors.type?.message) return null;
  return (
    <p role="alert" className="text-sm text-destructive">
      {errors.type.message}
    </p>
  );
}

/**
 * A sample account keeps the job's title (§17), so the title is shown as text
 * with no input. The value stays in the form's default values and goes to the
 * action unchanged.
 */
function SampleContractTitle({ control, title }: { control: HireControl; title: string }) {
  const id = useId();
  const { errors } = useFormState({ control, name: "title" });
  return (
    <Field aria-labelledby={id} data-invalid={Boolean(errors.title)} className="gap-1.5">
      <FieldTitle id={id} className="type-label">
        Contract title
      </FieldTitle>
      <p className="text-sm break-words">{title}</p>
      <FieldDescription className="type-caption">
        This is a sample account in FORGE&apos;s simulated marketplace, so a contract keeps its job&apos;s title.
      </FieldDescription>
      <FieldError errors={errors.title ? [errors.title] : undefined} className="type-caption" />
    </Field>
  );
}

export interface HireFormProps {
  defaults: CreateContractFormValues;
  type: ContractType;
  freelancerName: string;
  /** The freelancer's bid, for reference next to the amount. */
  bidText: string;
  /** "YYYY-MM-DD" today in India, the earliest start date offered by the picker. */
  today: string;
  /** Where "Cancel" goes (the proposal). */
  cancelHref: Route;
}

/**
 * The client's contract offer to a freelancer, prefilled from their proposal:
 * title, amount, dates, terms and the milestone plan. For a fixed-price
 * contract the milestones must add up to the amount; for an hourly contract
 * the amount is the hourly rate and each milestone is a billing period. A
 * sample account can't change the title.
 */
export function HireForm({ defaults, type, freelancerName, bidText, today, cancelHref }: HireFormProps) {
  const router = useRouter();
  const { viewer } = useViewer();
  const sampleAccount = Boolean(viewer?.isDemo);
  const [isPending, startTransition] = useTransition();
  const form = useForm<CreateContractFormValues, unknown, CreateContractInput>({
    resolver: zodResolver(createContractSchema),
    defaultValues: defaults,
  });
  const { fields, append, remove } = useFieldArray({ control: form.control, name: "milestones" });
  const startDate = useWatch({ control: form.control, name: "startDate" });
  const hourly = type === "HOURLY";
  const noun = hourly ? "billing period" : "milestone";
  const typeNote = contractTypeNote(type);

  const onValid = () =>
    startTransition(async () => {
      // The raw values (rupee text, "YYYY-MM-DD") go to the action, which parses them with the same schema.
      const result = await createContractAction(form.getValues());
      if (handleActionResult(result, { form })) {
        router.push(toRoute(`/client/contracts/${result.data.contractId}`));
        router.refresh();
      }
    });

  function addMilestone() {
    append(
      { title: hourly ? `Week ${fields.length + 1}` : "", description: "", amount: "", dueDate: "" },
      { shouldFocus: !hourly },
    );
  }

  return (
    <form onSubmit={form.handleSubmit(onValid)} noValidate className="space-y-8">
      <Section title="Offer" description={`${CONTRACT_TYPE_LABELS[type]} contract, from the job post.`}>
        <FieldGroup className="gap-5">
          {typeNote ? (
            <Alert variant="info">
              <AlertDescription>{typeNote}</AlertDescription>
            </Alert>
          ) : null}
          <ContractTypeError control={form.control} />
          {sampleAccount ? (
            <SampleContractTitle control={form.control} title={defaults.title} />
          ) : (
            <TextField control={form.control} name="title" label="Contract title" maxLength={CONTRACT_TITLE_MAX} showCount />
          )}
          <div className="grid gap-5 sm:grid-cols-3">
            <MoneyField
              control={form.control}
              name="amount"
              label={hourly ? "Hourly rate" : "Contract amount"}
              description={bidText}
              per={hourly ? "hour" : undefined}
            />
            <DateField control={form.control} name="startDate" label="Start date" min={today} />
            <DateField
              control={form.control}
              name="deadline"
              label="Deadline"
              optional
              min={typeof startDate === "string" && startDate ? startDate : today}
            />
          </div>
        </FieldGroup>
      </Section>

      <Section title="Terms" description={`What ${freelancerName} agrees to deliver and how you work together. Edit the starting text below.`}>
        <TextareaField
          control={form.control}
          name="terms"
          label="Contract terms"
          hideLabel
          rows={10}
          minLength={CONTRACT_TERMS_MIN}
          maxLength={CONTRACT_TERMS_MAX}
        />
      </Section>

      <Section
        title={hourly ? "Billing periods" : "Milestones"}
        description={
          hourly
            ? `Plan the first billing periods. You approve and settle each one after ${freelancerName} submits the work for it.`
            : `Split the work into up to ${CONTRACT_MILESTONES_MAX} milestones. You approve and settle each one after ${freelancerName} submits it.`
        }
      >
        <div className="space-y-3">
          <ol className="space-y-3">
            {fields.map((field, index) => (
              <li key={field.id}>
                <div role="group" aria-labelledby={`hire-${field.id}`} className="space-y-4 rounded-lg border bg-card p-3 sm:p-4">
                  <div className="flex items-center justify-between gap-2">
                    <p id={`hire-${field.id}`} className="type-label">
                      {hourly ? `Billing period ${index + 1}` : `Milestone ${index + 1}`}
                    </p>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      onClick={() => remove(index)}
                      disabled={fields.length === 1}
                      aria-label={`Remove ${noun} ${index + 1}`}
                    >
                      <Trash2Icon aria-hidden />
                    </Button>
                  </div>
                  <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_11rem] lg:grid-cols-[minmax(0,1fr)_11rem_12rem]">
                    <TextField control={form.control} name={`milestones.${index}.title`} label="Title" maxLength={MILESTONE_TITLE_MAX} />
                    <MoneyField control={form.control} name={`milestones.${index}.amount`} label="Amount" />
                    <DateField control={form.control} name={`milestones.${index}.dueDate`} label="Due date" optional />
                  </div>
                  <TextareaField
                    control={form.control}
                    name={`milestones.${index}.description`}
                    label="What is included"
                    optional
                    rows={2}
                    maxLength={MILESTONE_DESCRIPTION_MAX}
                  />
                </div>
              </li>
            ))}
          </ol>
          <MilestonesError control={form.control} />
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Button type="button" variant="outline" size="sm" onClick={addMilestone} disabled={fields.length >= CONTRACT_MILESTONES_MAX}>
              <PlusIcon data-icon="inline-start" aria-hidden />
              Add {noun}
            </Button>
            <span className="type-caption text-muted-foreground">
              {fields.length} of {CONTRACT_MILESTONES_MAX}
            </span>
          </div>
          <MilestoneTotal
            control={form.control}
            type={type}
            onUseTotal={(rupees) => form.setValue("amount", rupees, { shouldDirty: true, shouldValidate: form.formState.isSubmitted })}
          />
        </div>
      </Section>

      <div className="space-y-3 border-t pt-4">
        <FormRootError control={form.control} />
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button asChild variant="outline">
            <Link href={cancelHref}>Cancel</Link>
          </Button>
          <SubmitButton pending={isPending} pendingLabel="Sending offer">
            Send offer
          </SubmitButton>
        </div>
      </div>
    </form>
  );
}
