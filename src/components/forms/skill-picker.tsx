"use client";

import { useId } from "react";
import type * as React from "react";
import { useController, type FieldPath, type FieldValues } from "react-hook-form";
import { CharacterCount, FieldShell, asStringArray, describedBy } from "@/components/forms/field-shell";
import type { FieldControlProps } from "@/components/forms/fields";
import { MultiPicker, type PickerOption } from "@/components/forms/option-picker";

export interface SkillOption {
  /** Skill id. */
  value: string;
  label: string;
  /** Category name, used as the group heading. */
  group?: string;
}

export interface SkillPickerProps {
  /** Skills to choose from (loaded by the page from the taxonomy service). */
  options: SkillOption[];
  value: string[];
  onChange: (value: string[]) => void;
  max: number;
  id?: string;
  disabled?: boolean;
  invalid?: boolean;
  describedBy?: string;
  onBlur?: () => void;
  triggerRef?: React.Ref<HTMLButtonElement>;
}

/** Searchable skill selection grouped by category, with removable chips and a maximum. */
export function SkillPicker({ options, value, onChange, max, ...rest }: SkillPickerProps) {
  const pickerOptions: PickerOption[] = options;
  return (
    <MultiPicker
      {...rest}
      options={pickerOptions}
      value={value}
      onChange={onChange}
      max={max}
      chips="below"
      addLabel={value.length > 0 ? "Add more skills" : "Add skills"}
      searchPlaceholder="Search skills"
      emptyText="No skills match. Try a broader term."
    />
  );
}

export interface SkillPickerFieldProps<T extends FieldValues, N extends FieldPath<T>, TT = T> extends FieldControlProps<T, N, TT> {
  options: SkillOption[];
  max: number;
}

/** SkillPicker bound to a `string[]` form field of skill ids. */
export function SkillPickerField<T extends FieldValues, N extends FieldPath<T>, TT = T>({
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
}: SkillPickerFieldProps<T, N, TT>) {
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
      aside={<CharacterCount length={value.length} max={max} />}
    >
      <SkillPicker
        id={id}
        triggerRef={ref}
        options={options}
        value={value}
        onChange={onChange}
        onBlur={onBlur}
        max={max}
        disabled={isDisabled}
        invalid={fieldState.invalid}
        describedBy={describedBy(id, Boolean(description), Boolean(fieldState.error))}
      />
    </FieldShell>
  );
}
