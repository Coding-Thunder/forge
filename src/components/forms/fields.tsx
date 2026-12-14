"use client";

import { useId } from "react";
import type * as React from "react";
import { useController, type FieldPath, type FieldValues, type UseControllerProps } from "react-hook-form";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldContent, FieldDescription, FieldError, FieldLabel, FieldLegend, FieldSet } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { InputGroup, InputGroupAddon, InputGroupInput, InputGroupText } from "@/components/ui/input-group";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { CharacterCount, FieldShell, describedBy } from "@/components/forms/field-shell";
import { formatMoney, moneyRupeesSchema } from "@/lib/money";
import { cn } from "@/lib/utils";

/**
 * React Hook Form field wrappers. Each takes `control` and `name` from
 * `useForm()` and renders label, description, control and error with the
 * right ids and aria attributes:
 *
 *   <TextField control={form.control} name="title" label="Job title" maxLength={120} />
 *
 * Values are plain strings/booleans as typed by the person; the shared Zod
 * schema (via zodResolver and again in the server action) converts them.
 */
export interface FieldControlProps<
  TFieldValues extends FieldValues,
  TName extends FieldPath<TFieldValues>,
  TTransformed = TFieldValues,
> {
  control: NonNullable<UseControllerProps<TFieldValues, TName, TTransformed>["control"]>;
  name: TName;
  label: string;
  description?: React.ReactNode;
  /** Adds "(optional)" after the label. Required is the default and is not marked. */
  optional?: boolean;
  disabled?: boolean;
  hideLabel?: boolean;
  className?: string;
}

export interface FieldOption {
  value: string;
  label: string;
  description?: string;
  disabled?: boolean;
}

function asText(value: unknown): string {
  if (typeof value === "string") return value;
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return "";
}

// Text ------------------------------------------------------------------------

export interface TextFieldProps<T extends FieldValues, N extends FieldPath<T>, TT = T> extends FieldControlProps<T, N, TT> {
  type?: "text" | "email" | "url" | "tel" | "password" | "number" | "search";
  placeholder?: string;
  autoComplete?: string;
  inputMode?: React.HTMLAttributes<HTMLInputElement>["inputMode"];
  maxLength?: number;
  /** Show "12 / 120" next to the label (needs maxLength). */
  showCount?: boolean;
  prefix?: React.ReactNode;
  suffix?: React.ReactNode;
  autoFocus?: boolean;
}

export function TextField<T extends FieldValues, N extends FieldPath<T>, TT = T>({
  control,
  name,
  label,
  description,
  optional,
  disabled,
  hideLabel,
  className,
  type = "text",
  placeholder,
  autoComplete,
  inputMode,
  maxLength,
  showCount = false,
  prefix,
  suffix,
  autoFocus,
}: TextFieldProps<T, N, TT>) {
  const id = useId();
  const { field, fieldState } = useController({ control, name, disabled });
  const { ref, value: rawValue, onChange, onBlur, name: inputName, disabled: isDisabled } = field;
  const value = asText(rawValue);
  const inputProps = {
    id,
    name: inputName,
    ref: ref,
    type,
    value,
    placeholder,
    autoComplete,
    inputMode,
    maxLength,
    autoFocus,
    disabled: isDisabled,
    onBlur: onBlur,
    onChange: (event: React.ChangeEvent<HTMLInputElement>) => onChange(event.target.value),
    "aria-invalid": fieldState.invalid || undefined,
    "aria-describedby": describedBy(id, Boolean(description), Boolean(fieldState.error)),
  };
  return (
    <FieldShell
      id={id}
      label={label}
      description={description}
      error={fieldState.error}
      optional={optional}
      disabled={isDisabled}
      hideLabel={hideLabel}
      className={className}
      aside={showCount && maxLength ? <CharacterCount length={value.length} max={maxLength} /> : null}
    >
      {prefix || suffix ? (
        <InputGroup>
          {prefix ? (
            <InputGroupAddon>
              <InputGroupText>{prefix}</InputGroupText>
            </InputGroupAddon>
          ) : null}
          <InputGroupInput {...inputProps} />
          {suffix ? (
            <InputGroupAddon align="inline-end">
              <InputGroupText>{suffix}</InputGroupText>
            </InputGroupAddon>
          ) : null}
        </InputGroup>
      ) : (
        <Input {...inputProps} />
      )}
    </FieldShell>
  );
}

// Textarea ----------------------------------------------------------------------

export interface TextareaFieldProps<T extends FieldValues, N extends FieldPath<T>, TT = T> extends FieldControlProps<T, N, TT> {
  placeholder?: string;
  rows?: number;
  /** Shows a live counter; typing past it is allowed so the error can explain the limit. */
  maxLength?: number;
  /** Minimum useful length, shown in the counter hint ("at least 100 characters"). */
  minLength?: number;
}

export function TextareaField<T extends FieldValues, N extends FieldPath<T>, TT = T>({
  control,
  name,
  label,
  description,
  optional,
  disabled,
  hideLabel,
  className,
  placeholder,
  rows = 5,
  maxLength,
  minLength,
}: TextareaFieldProps<T, N, TT>) {
  const id = useId();
  const { field, fieldState } = useController({ control, name, disabled });
  const { ref, value: rawValue, onChange, onBlur, name: inputName, disabled: isDisabled } = field;
  const value = asText(rawValue);
  const hint =
    minLength && value.trim().length < minLength ? (
      <span className="type-caption text-muted-foreground">At least {minLength.toLocaleString("en-IN")} characters</span>
    ) : null;
  return (
    <FieldShell
      id={id}
      label={label}
      description={description}
      error={fieldState.error}
      optional={optional}
      disabled={isDisabled}
      hideLabel={hideLabel}
      className={className}
      aside={maxLength ? <CharacterCount length={value.length} max={maxLength} /> : null}
    >
      <Textarea
        id={id}
        name={inputName}
        ref={ref}
        value={value}
        rows={rows}
        placeholder={placeholder}
        disabled={isDisabled}
        onBlur={onBlur}
        onChange={(event) => onChange(event.target.value)}
        aria-invalid={fieldState.invalid || undefined}
        aria-describedby={describedBy(id, Boolean(description), Boolean(fieldState.error))}
        className="max-h-[32rem] min-h-24 leading-relaxed"
      />
      {hint}
    </FieldShell>
  );
}

// Select --------------------------------------------------------------------------

export interface SelectFieldProps<T extends FieldValues, N extends FieldPath<T>, TT = T> extends FieldControlProps<T, N, TT> {
  options: FieldOption[];
  placeholder?: string;
}

export function SelectField<T extends FieldValues, N extends FieldPath<T>, TT = T>({
  control,
  name,
  label,
  description,
  optional,
  disabled,
  hideLabel,
  className,
  options,
  placeholder = "Select an option",
}: SelectFieldProps<T, N, TT>) {
  const id = useId();
  const { field, fieldState } = useController({ control, name, disabled });
  const { ref, value: rawValue, onChange, onBlur, name: inputName, disabled: isDisabled } = field;
  return (
    <FieldShell
      id={id}
      label={label}
      description={description}
      error={fieldState.error}
      optional={optional}
      disabled={isDisabled}
      hideLabel={hideLabel}
      className={className}
    >
      <Select
        name={inputName}
        value={asText(rawValue)}
        onValueChange={onChange}
        onOpenChange={(open) => {
          if (!open) onBlur();
        }}
        disabled={isDisabled}
      >
        <SelectTrigger
          id={id}
          ref={ref}
          className="w-full"
          aria-invalid={fieldState.invalid || undefined}
          aria-describedby={describedBy(id, Boolean(description), Boolean(fieldState.error))}
        >
          <SelectValue placeholder={placeholder} />
        </SelectTrigger>
        <SelectContent position="popper" className="max-h-72">
          {options.map((option) => (
            <SelectItem key={option.value} value={option.value} disabled={option.disabled}>
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </FieldShell>
  );
}

// Money ---------------------------------------------------------------------------

export interface MoneyFieldProps<T extends FieldValues, N extends FieldPath<T>, TT = T> extends FieldControlProps<T, N, TT> {
  placeholder?: string;
  /** Suffix after the amount, e.g. "/hr". */
  per?: "hour" | "month" | "year";
}

const PER_SUFFIX = { hour: "/hr", month: "/mo", year: "/yr" } as const;

/**
 * Rupee amount input. The form value is the text typed ("1250.50"); validate
 * it with `MoneySchema`/`moneyRupees()` from `@/lib/money`, which outputs paise.
 * Use `rupeesInputFromMinor()` from `@/lib/forms` for default values.
 */
export function MoneyField<T extends FieldValues, N extends FieldPath<T>, TT = T>({
  control,
  name,
  label,
  description,
  optional,
  disabled,
  hideLabel,
  className,
  placeholder = "0",
  per,
}: MoneyFieldProps<T, N, TT>) {
  const id = useId();
  const { field, fieldState } = useController({ control, name, disabled });
  const { ref, value: rawValue, onChange, onBlur, name: inputName, disabled: isDisabled } = field;
  const value = asText(rawValue);
  const parsed = value.trim() ? moneyRupeesSchema.safeParse(value) : null;
  const preview = parsed?.success && parsed.data >= 100_000 ? formatMoney(parsed.data) : null;
  return (
    <FieldShell
      id={id}
      label={label}
      description={description}
      error={fieldState.error}
      optional={optional}
      disabled={isDisabled}
      hideLabel={hideLabel}
      className={className}
      aside={preview ? <span className="type-caption type-figure text-muted-foreground">{preview}</span> : null}
    >
      <InputGroup>
        <InputGroupAddon>
          <InputGroupText className="type-figure text-foreground/70">₹</InputGroupText>
        </InputGroupAddon>
        <InputGroupInput
          id={id}
          name={inputName}
          ref={ref}
          type="text"
          inputMode="decimal"
          autoComplete="off"
          value={value}
          placeholder={placeholder}
          disabled={isDisabled}
          onBlur={onBlur}
          onChange={(event) => onChange(event.target.value)}
          aria-invalid={fieldState.invalid || undefined}
          aria-describedby={describedBy(id, Boolean(description), Boolean(fieldState.error))}
          className="type-figure"
        />
        {per ? (
          <InputGroupAddon align="inline-end">
            <InputGroupText>{PER_SUFFIX[per]}</InputGroupText>
          </InputGroupAddon>
        ) : null}
      </InputGroup>
    </FieldShell>
  );
}

// Date ----------------------------------------------------------------------------

export interface DateFieldProps<T extends FieldValues, N extends FieldPath<T>, TT = T> extends FieldControlProps<T, N, TT> {
  /** "YYYY-MM-DD" bounds (use `toIstDateInputValue()` from `@/lib/format`). */
  min?: string;
  max?: string;
}

/** Calendar date as "YYYY-MM-DD" (India). */
export function DateField<T extends FieldValues, N extends FieldPath<T>, TT = T>({
  control,
  name,
  label,
  description,
  optional,
  disabled,
  hideLabel,
  className,
  min,
  max,
}: DateFieldProps<T, N, TT>) {
  const id = useId();
  const { field, fieldState } = useController({ control, name, disabled });
  const { ref, value: rawValue, onChange, onBlur, name: inputName, disabled: isDisabled } = field;
  return (
    <FieldShell
      id={id}
      label={label}
      description={description}
      error={fieldState.error}
      optional={optional}
      disabled={isDisabled}
      hideLabel={hideLabel}
      className={className}
    >
      <Input
        id={id}
        name={inputName}
        ref={ref}
        type="date"
        min={min}
        max={max}
        value={asText(rawValue)}
        disabled={isDisabled}
        onBlur={onBlur}
        onChange={(event) => onChange(event.target.value)}
        aria-invalid={fieldState.invalid || undefined}
        aria-describedby={describedBy(id, Boolean(description), Boolean(fieldState.error))}
        className="w-full sm:w-48"
      />
    </FieldShell>
  );
}

// Switch and checkbox ------------------------------------------------------------

type ToggleFieldProps<T extends FieldValues, N extends FieldPath<T>, TT = T> = Omit<FieldControlProps<T, N, TT>, "optional" | "hideLabel">;

/** A setting that applies immediately when saved ("Email me about new messages"). */
export function SwitchField<T extends FieldValues, N extends FieldPath<T>, TT = T>({
  control,
  name,
  label,
  description,
  disabled,
  className,
}: ToggleFieldProps<T, N, TT>) {
  const id = useId();
  const { field, fieldState } = useController({ control, name, disabled });
  const { ref, value: rawValue, onChange, onBlur, name: inputName, disabled: isDisabled } = field;
  return (
    <Field
      orientation="horizontal"
      data-invalid={fieldState.invalid}
      data-disabled={isDisabled}
      className={cn("items-start justify-between gap-4 rounded-lg border bg-card p-3", className)}
    >
      <FieldContent>
        <FieldLabel htmlFor={id} className="type-label">
          {label}
        </FieldLabel>
        {description ? (
          <FieldDescription id={`${id}-description`} className="type-caption">
            {description}
          </FieldDescription>
        ) : null}
        <FieldError id={`${id}-error`} errors={fieldState.error ? [fieldState.error] : undefined} className="type-caption" />
      </FieldContent>
      <Switch
        id={id}
        name={inputName}
        ref={ref}
        checked={rawValue === true}
        onCheckedChange={onChange}
        onBlur={onBlur}
        disabled={isDisabled}
        aria-invalid={fieldState.invalid || undefined}
        aria-describedby={describedBy(id, Boolean(description), Boolean(fieldState.error))}
        className="mt-0.5"
      />
    </Field>
  );
}

/** A single yes/no choice, e.g. accepting the terms. */
export function CheckboxField<T extends FieldValues, N extends FieldPath<T>, TT = T>({
  control,
  name,
  label,
  description,
  disabled,
  className,
}: ToggleFieldProps<T, N, TT>) {
  const id = useId();
  const { field, fieldState } = useController({ control, name, disabled });
  const { ref, value: rawValue, onChange, onBlur, name: inputName, disabled: isDisabled } = field;
  return (
    <Field orientation="horizontal" data-invalid={fieldState.invalid} data-disabled={isDisabled} className={cn("items-start gap-2.5", className)}>
      <Checkbox
        id={id}
        name={inputName}
        ref={ref}
        checked={rawValue === true}
        onCheckedChange={(checked) => onChange(checked === true)}
        onBlur={onBlur}
        disabled={isDisabled}
        aria-invalid={fieldState.invalid || undefined}
        aria-describedby={describedBy(id, Boolean(description), Boolean(fieldState.error))}
        className="mt-0.5"
      />
      <FieldContent>
        <FieldLabel htmlFor={id} className="font-normal leading-snug">
          {label}
        </FieldLabel>
        {description ? (
          <FieldDescription id={`${id}-description`} className="type-caption">
            {description}
          </FieldDescription>
        ) : null}
        <FieldError id={`${id}-error`} errors={fieldState.error ? [fieldState.error] : undefined} className="type-caption" />
      </FieldContent>
    </Field>
  );
}

// Radio group ---------------------------------------------------------------------

export interface RadioGroupFieldProps<T extends FieldValues, N extends FieldPath<T>, TT = T> extends FieldControlProps<T, N, TT> {
  options: FieldOption[];
  /** `cards` shows each option as a bordered, selectable card (good with descriptions). */
  variant?: "list" | "cards";
  orientation?: "vertical" | "horizontal";
}

export function RadioGroupField<T extends FieldValues, N extends FieldPath<T>, TT = T>({
  control,
  name,
  label,
  description,
  optional,
  disabled,
  hideLabel,
  className,
  options,
  variant = "list",
  orientation = "vertical",
}: RadioGroupFieldProps<T, N, TT>) {
  const id = useId();
  const { field, fieldState } = useController({ control, name, disabled });
  const { ref, value: rawValue, onChange, onBlur, name: inputName, disabled: isDisabled } = field;
  return (
    <FieldSet data-invalid={fieldState.invalid} className={cn("gap-2", className)}>
      <FieldLegend variant="label" className={cn("type-label mb-0", hideLabel && "sr-only")}>
        {label}
        {optional ? <span className="ml-1 font-normal text-muted-foreground">(optional)</span> : null}
      </FieldLegend>
      {description ? (
        <FieldDescription id={`${id}-description`} className="-mt-1 type-caption">
          {description}
        </FieldDescription>
      ) : null}
      <RadioGroup
        name={inputName}
        ref={ref}
        value={asText(rawValue)}
        onValueChange={onChange}
        onBlur={onBlur}
        disabled={isDisabled}
        aria-invalid={fieldState.invalid || undefined}
        aria-describedby={describedBy(id, Boolean(description), Boolean(fieldState.error))}
        className={cn(
          orientation === "horizontal" ? "flex flex-wrap gap-x-5 gap-y-2" : "grid gap-2",
          variant === "cards" && orientation === "horizontal" && "grid gap-2 sm:grid-cols-2",
        )}
      >
        {options.map((option) => {
          const optionId = `${id}-${option.value}`;
          if (variant === "cards") {
            return (
              <FieldLabel key={option.value} htmlFor={optionId} className="w-full">
                <Field orientation="horizontal" data-disabled={option.disabled} className="items-start gap-2.5">
                  <RadioGroupItem id={optionId} value={option.value} disabled={option.disabled} className="mt-0.5" />
                  <FieldContent>
                    <span className="type-label text-foreground">{option.label}</span>
                    {option.description ? <span className="type-caption font-normal text-muted-foreground">{option.description}</span> : null}
                  </FieldContent>
                </Field>
              </FieldLabel>
            );
          }
          return (
            <Field key={option.value} orientation="horizontal" data-disabled={option.disabled} className="w-auto items-start gap-2">
              <RadioGroupItem id={optionId} value={option.value} disabled={option.disabled} className="mt-0.5" />
              <FieldContent>
                <FieldLabel htmlFor={optionId} className="font-normal">
                  {option.label}
                </FieldLabel>
                {option.description ? <FieldDescription className="type-caption">{option.description}</FieldDescription> : null}
              </FieldContent>
            </Field>
          );
        })}
      </RadioGroup>
      <FieldError id={`${id}-error`} errors={fieldState.error ? [fieldState.error] : undefined} className="type-caption" />
    </FieldSet>
  );
}
