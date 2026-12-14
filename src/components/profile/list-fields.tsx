"use client";

import { useId } from "react";
import type * as React from "react";
import { PlusIcon, Trash2Icon } from "lucide-react";
import { useController, useFormState, type FieldPath, type FieldValues } from "react-hook-form";
import type { FieldControlProps } from "@/components/forms/fields";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { LANGUAGE_PROFICIENCIES, LANGUAGE_PROFICIENCY_LABELS, type LanguageProficiency } from "@/lib/domain/enums";
import { LIMITS } from "@/lib/domain/limits";
import { LANGUAGE_OPTIONS } from "@/lib/validation/profile";
import { cn } from "@/lib/utils";

/**
 * Repeating rows for the profile forms (languages, education,
 * certifications), bound to an array field of a React Hook Form. Values are
 * the strings people type; the shared Zod schemas convert them.
 */

const FP = LIMITS.freelancerProfile;

export interface LanguageRow {
  name: string;
  proficiency: LanguageProficiency | "";
}

export interface EducationRow {
  school: string;
  degree: string;
  from: string;
  to: string;
}

export interface CertificationRow {
  name: string;
  issuer: string;
  year: string;
}

function text(value: unknown): string {
  if (typeof value === "string") return value;
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return "";
}

function record(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === "object" ? (value as Record<string, unknown>) : {};
}

function rowsOf<R>(value: unknown, toRow: (entry: Record<string, unknown>) => R): R[] {
  return Array.isArray(value) ? value.map((entry) => toRow(record(entry))) : [];
}

function isProficiency(value: unknown): value is LanguageProficiency {
  return typeof value === "string" && (LANGUAGE_PROFICIENCIES as readonly string[]).includes(value);
}

/** Every validation message under an array field ("languages", "languages.1.name", …), in order. */
function messagesOf(error: unknown): string[] {
  const found: string[] = [];
  const visit = (node: unknown) => {
    if (node === null || typeof node !== "object") return;
    const entry = node as Record<string, unknown>;
    if (typeof entry.message === "string" && entry.message) found.push(entry.message);
    for (const [key, child] of Object.entries(entry)) {
      if (key !== "ref" && key !== "message" && key !== "type" && key !== "types") visit(child);
    }
  };
  visit(error);
  return [...new Set(found)];
}

/** The error object stored for `name` (React Hook Form nests array errors by index). */
function errorAt(errors: unknown, name: string): unknown {
  return name.split(".").reduce<unknown>((node, key) => record(node)[key], errors);
}

function ListShell({
  id,
  label,
  description,
  optional,
  messages,
  children,
  addLabel,
  onAdd,
  canAdd,
  disabled,
}: {
  id: string;
  label: string;
  description?: React.ReactNode;
  optional?: boolean;
  messages: string[];
  children: React.ReactNode;
  addLabel: string;
  onAdd: () => void;
  canAdd: boolean;
  disabled?: boolean;
}) {
  return (
    <fieldset aria-describedby={messages.length > 0 ? `${id}-error` : description ? `${id}-description` : undefined} className="space-y-2">
      <legend className="type-label">
        {label}
        {optional ? <span className="ml-1 font-normal text-muted-foreground">(optional)</span> : null}
      </legend>
      {description ? (
        <p id={`${id}-description`} className="type-caption text-muted-foreground">
          {description}
        </p>
      ) : null}
      {children}
      {messages.length > 0 ? (
        <ul id={`${id}-error`} role="alert" className="space-y-0.5 type-caption text-destructive">
          {messages.map((message) => (
            <li key={message}>{message}</li>
          ))}
        </ul>
      ) : null}
      <Button type="button" variant="outline" size="sm" onClick={onAdd} disabled={disabled || !canAdd}>
        <PlusIcon data-icon="inline-start" aria-hidden />
        {addLabel}
      </Button>
    </fieldset>
  );
}

function RemoveButton({ label, onClick, disabled }: { label: string; onClick: () => void; disabled?: boolean }) {
  return (
    <Button type="button" variant="ghost" size="icon" aria-label={label} onClick={onClick} disabled={disabled} className="shrink-0">
      <Trash2Icon aria-hidden />
    </Button>
  );
}

/** Languages with proficiency (at most 10, no duplicates). */
export function LanguagesField<T extends FieldValues, N extends FieldPath<T>, TT = T>({
  control,
  name,
  label,
  description,
  optional,
  disabled,
  className,
}: FieldControlProps<T, N, TT>) {
  const id = useId();
  const { field } = useController({ control, name, disabled });
  const { errors } = useFormState({ control, name });
  const rows = rowsOf<LanguageRow>(field.value, (entry) => ({
    name: text(entry.name),
    proficiency: isProficiency(entry.proficiency) ? entry.proficiency : "",
  }));
  const update = (next: LanguageRow[]) => field.onChange(next);
  const listId = `${id}-suggestions`;
  return (
    <div className={cn(className)}>
      <ListShell
        id={id}
        label={label}
        description={description}
        optional={optional}
        messages={messagesOf(errorAt(errors, name))}
        addLabel="Add a language"
        onAdd={() => update([...rows, { name: "", proficiency: "" }])}
        canAdd={rows.length < FP.languagesMax}
        disabled={field.disabled}
      >
        <datalist id={listId}>
          {LANGUAGE_OPTIONS.map((option) => (
            <option key={option} value={option} />
          ))}
        </datalist>
        {rows.length === 0 ? <p className="type-caption text-muted-foreground">No languages added yet.</p> : null}
        <ul className="space-y-2">
          {rows.map((row, index) => (
            <li key={index} className="flex flex-col gap-2 rounded-lg border bg-card p-2 sm:flex-row sm:items-center">
              <Input
                aria-label={`Language ${index + 1}`}
                list={listId}
                value={row.name}
                maxLength={FP.languageNameMax}
                placeholder="English"
                disabled={field.disabled}
                onBlur={field.onBlur}
                onChange={(event) => update(rows.map((entry, at) => (at === index ? { ...entry, name: event.target.value } : entry)))}
                className="sm:flex-1"
              />
              <div className="flex items-center gap-2">
                <Select
                  value={row.proficiency}
                  disabled={field.disabled}
                  onValueChange={(value) =>
                    update(rows.map((entry, at) => (at === index && isProficiency(value) ? { ...entry, proficiency: value } : entry)))
                  }
                >
                  <SelectTrigger aria-label={`How well you speak language ${index + 1}`} className="w-full sm:w-40">
                    <SelectValue placeholder="Proficiency" />
                  </SelectTrigger>
                  <SelectContent position="popper">
                    {LANGUAGE_PROFICIENCIES.map((level) => (
                      <SelectItem key={level} value={level}>
                        {LANGUAGE_PROFICIENCY_LABELS[level]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <RemoveButton
                  label={`Remove ${row.name.trim() || `language ${index + 1}`}`}
                  disabled={field.disabled}
                  onClick={() => update(rows.filter((_, at) => at !== index))}
                />
              </div>
            </li>
          ))}
        </ul>
      </ListShell>
    </div>
  );
}

/** Schools and degrees with optional years. */
export function EducationField<T extends FieldValues, N extends FieldPath<T>, TT = T>({
  control,
  name,
  label,
  description,
  optional,
  disabled,
  className,
}: FieldControlProps<T, N, TT>) {
  const id = useId();
  const { field } = useController({ control, name, disabled });
  const { errors } = useFormState({ control, name });
  const rows = rowsOf<EducationRow>(field.value, (entry) => ({
    school: text(entry.school),
    degree: text(entry.degree),
    from: text(entry.from),
    to: text(entry.to),
  }));
  const update = (next: EducationRow[]) => field.onChange(next);
  const set = (index: number, patch: Partial<EducationRow>) => update(rows.map((entry, at) => (at === index ? { ...entry, ...patch } : entry)));
  return (
    <div className={cn(className)}>
      <ListShell
        id={id}
        label={label}
        description={description}
        optional={optional}
        messages={messagesOf(errorAt(errors, name))}
        addLabel="Add education"
        onAdd={() => update([...rows, { school: "", degree: "", from: "", to: "" }])}
        canAdd={rows.length < FP.educationMax}
        disabled={field.disabled}
      >
        {rows.length === 0 ? <p className="type-caption text-muted-foreground">No education added yet.</p> : null}
        <ul className="space-y-2">
          {rows.map((row, index) => (
            <li key={index} className="grid gap-2 rounded-lg border bg-card p-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
              <Input
                aria-label={`School or university ${index + 1}`}
                placeholder="School or university"
                value={row.school}
                maxLength={FP.schoolMax}
                disabled={field.disabled}
                onBlur={field.onBlur}
                onChange={(event) => set(index, { school: event.target.value })}
              />
              <Input
                aria-label={`Degree or course ${index + 1}`}
                placeholder="Degree or course"
                value={row.degree}
                maxLength={FP.degreeMax}
                disabled={field.disabled}
                onBlur={field.onBlur}
                onChange={(event) => set(index, { degree: event.target.value })}
              />
              <div className="flex items-center gap-2 sm:row-span-2 sm:self-start">
                <RemoveButton
                  label={`Remove ${row.school.trim() || `education ${index + 1}`}`}
                  disabled={field.disabled}
                  onClick={() => update(rows.filter((_, at) => at !== index))}
                />
              </div>
              <div className="grid grid-cols-2 gap-2 sm:col-span-2">
                <Input
                  aria-label={`Start year ${index + 1}`}
                  placeholder="From (year)"
                  inputMode="numeric"
                  maxLength={4}
                  value={row.from}
                  disabled={field.disabled}
                  onBlur={field.onBlur}
                  onChange={(event) => set(index, { from: event.target.value })}
                />
                <Input
                  aria-label={`End year ${index + 1}`}
                  placeholder="To (year)"
                  inputMode="numeric"
                  maxLength={4}
                  value={row.to}
                  disabled={field.disabled}
                  onBlur={field.onBlur}
                  onChange={(event) => set(index, { to: event.target.value })}
                />
              </div>
            </li>
          ))}
        </ul>
      </ListShell>
    </div>
  );
}

/** Certifications with the issuer and year. */
export function CertificationsField<T extends FieldValues, N extends FieldPath<T>, TT = T>({
  control,
  name,
  label,
  description,
  optional,
  disabled,
  className,
}: FieldControlProps<T, N, TT>) {
  const id = useId();
  const { field } = useController({ control, name, disabled });
  const { errors } = useFormState({ control, name });
  const rows = rowsOf<CertificationRow>(field.value, (entry) => ({
    name: text(entry.name),
    issuer: text(entry.issuer),
    year: text(entry.year),
  }));
  const update = (next: CertificationRow[]) => field.onChange(next);
  const set = (index: number, patch: Partial<CertificationRow>) =>
    update(rows.map((entry, at) => (at === index ? { ...entry, ...patch } : entry)));
  return (
    <div className={cn(className)}>
      <ListShell
        id={id}
        label={label}
        description={description}
        optional={optional}
        messages={messagesOf(errorAt(errors, name))}
        addLabel="Add a certification"
        onAdd={() => update([...rows, { name: "", issuer: "", year: "" }])}
        canAdd={rows.length < FP.certificationsMax}
        disabled={field.disabled}
      >
        {rows.length === 0 ? <p className="type-caption text-muted-foreground">No certifications added yet.</p> : null}
        <ul className="space-y-2">
          {rows.map((row, index) => (
            <li key={index} className="flex flex-col gap-2 rounded-lg border bg-card p-3 sm:flex-row sm:items-center">
              <Input
                aria-label={`Certification ${index + 1}`}
                placeholder="Certification"
                value={row.name}
                maxLength={FP.certificationNameMax}
                disabled={field.disabled}
                onBlur={field.onBlur}
                onChange={(event) => set(index, { name: event.target.value })}
                className="sm:flex-1"
              />
              <Input
                aria-label={`Issued by ${index + 1}`}
                placeholder="Issued by"
                value={row.issuer}
                maxLength={FP.issuerMax}
                disabled={field.disabled}
                onBlur={field.onBlur}
                onChange={(event) => set(index, { issuer: event.target.value })}
                className="sm:flex-1"
              />
              <div className="flex items-center gap-2">
                <Input
                  aria-label={`Year ${index + 1}`}
                  placeholder="Year"
                  inputMode="numeric"
                  maxLength={4}
                  value={row.year}
                  disabled={field.disabled}
                  onBlur={field.onBlur}
                  onChange={(event) => set(index, { year: event.target.value })}
                  className="w-full sm:w-24"
                />
                <RemoveButton
                  label={`Remove ${row.name.trim() || `certification ${index + 1}`}`}
                  disabled={field.disabled}
                  onClick={() => update(rows.filter((_, at) => at !== index))}
                />
              </div>
            </li>
          ))}
        </ul>
      </ListShell>
    </div>
  );
}
