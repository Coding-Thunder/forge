"use client";

import { useId } from "react";
import { useController, type FieldPath, type FieldValues } from "react-hook-form";
import { CharacterCount, FieldShell, asStringArray, describedBy } from "@/components/forms/field-shell";
import type { FieldControlProps } from "@/components/forms/fields";
import { MultiPicker, SinglePicker, type PickerOption } from "@/components/forms/option-picker";

export type { PickerOption } from "@/components/forms/option-picker";

export interface MultiSelectFieldProps<T extends FieldValues, N extends FieldPath<T>, TT = T> extends FieldControlProps<T, N, TT> {
  options: PickerOption[];
  max?: number;
  placeholder?: string;
  searchPlaceholder?: string;
  emptyText?: string;
}

/** Several values from a searchable list; the form value is `string[]`. */
export function MultiSelectField<T extends FieldValues, N extends FieldPath<T>, TT = T>({
  control,
  name,
  label,
  description,
  optional,
  disabled,
  hideLabel,
  className,
  options,
  max,
  placeholder,
  searchPlaceholder,
  emptyText,
}: MultiSelectFieldProps<T, N, TT>) {
  const id = useId();
  const { field, fieldState } = useController({ control, name, disabled });
  const { ref, value: rawValue, onChange, onBlur, disabled: isDisabled } = field;
  const value = asStringArray(rawValue);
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
      aside={max ? <CharacterCount length={value.length} max={max} /> : null}
    >
      <MultiPicker
        id={id}
        triggerRef={ref}
        options={options}
        value={value}
        onChange={onChange}
        onBlur={onBlur}
        max={max}
        placeholder={placeholder}
        searchPlaceholder={searchPlaceholder}
        emptyText={emptyText}
        disabled={isDisabled}
        invalid={fieldState.invalid}
        describedBy={describedBy(id, Boolean(description), Boolean(fieldState.error))}
      />
    </FieldShell>
  );
}

export interface ComboboxFieldProps<T extends FieldValues, N extends FieldPath<T>, TT = T> extends FieldControlProps<T, N, TT> {
  options: PickerOption[];
  placeholder?: string;
  searchPlaceholder?: string;
  emptyText?: string;
}

/** One value from a long searchable list (city, category); the form value is a string ("" when empty). */
export function ComboboxField<T extends FieldValues, N extends FieldPath<T>, TT = T>({
  control,
  name,
  label,
  description,
  optional,
  disabled,
  hideLabel,
  className,
  options,
  placeholder,
  searchPlaceholder,
  emptyText,
}: ComboboxFieldProps<T, N, TT>) {
  const id = useId();
  const { field, fieldState } = useController({ control, name, disabled });
  const { ref, value: rawValue, onChange, onBlur, disabled: isDisabled } = field;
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
      <SinglePicker
        id={id}
        triggerRef={ref}
        options={options}
        value={typeof rawValue === "string" ? rawValue : ""}
        onChange={onChange}
        onBlur={onBlur}
        clearable={optional}
        placeholder={placeholder}
        searchPlaceholder={searchPlaceholder}
        emptyText={emptyText}
        disabled={isDisabled}
        invalid={fieldState.invalid}
        describedBy={describedBy(id, Boolean(description), Boolean(fieldState.error))}
      />
    </FieldShell>
  );
}
