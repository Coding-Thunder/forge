"use client";

import { useId, useState } from "react";
import type * as React from "react";
import { MultiPicker, SinglePicker, type PickerOption } from "@/components/forms/option-picker";
import { useUrlParams } from "@/components/shared/use-url-params";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { cn } from "@/lib/utils";

/**
 * URL-driven filter controls for the marketplace filter panels. Each control
 * reads its query parameter and writes it back with `useUrlParams` (which
 * resets the page). Lists are comma-separated (`?experience=ENTRY,EXPERT`).
 */

export interface FilterOption {
  value: string;
  label: string;
}

function readList(value: string | null): string[] {
  return value
    ? value
        .split(",")
        .map((item) => item.trim())
        .filter(Boolean)
    : [];
}

function FilterGroup({ legend, children, className }: { legend: string; children: React.ReactNode; className?: string }) {
  return (
    <fieldset className={cn("min-w-0 space-y-2.5", className)}>
      <legend className="type-label mb-2.5 text-foreground">{legend}</legend>
      {children}
    </fieldset>
  );
}

/** Several values of one parameter, as checkboxes. */
export function CheckboxFilter({ legend, param, options }: { legend: string; param: string; options: FilterOption[] }) {
  const { searchParams, setParams } = useUrlParams();
  const id = useId();
  const selected = readList(searchParams.get(param));
  const toggle = (value: string, checked: boolean) => {
    const next = checked ? [...selected, value] : selected.filter((item) => item !== value);
    const ordered = options.map((option) => option.value).filter((option) => next.includes(option));
    setParams({ [param]: ordered.length > 0 ? ordered.join(",") : null });
  };
  return (
    <FilterGroup legend={legend}>
      {options.map((option) => {
        const optionId = `${id}-${option.value}`;
        return (
          <div key={option.value} className="flex items-center gap-2">
            <Checkbox
              id={optionId}
              checked={selected.includes(option.value)}
              onCheckedChange={(checked) => toggle(option.value, checked === true)}
            />
            <Label htmlFor={optionId} className="font-normal text-foreground">
              {option.label}
            </Label>
          </div>
        );
      })}
    </FilterGroup>
  );
}

const ANY = "__any__";

/** One value of a parameter (or none), as radio buttons. */
export function RadioFilter({
  legend,
  param,
  options,
  anyLabel,
}: {
  legend: string;
  param: string;
  options: FilterOption[];
  anyLabel: string;
}) {
  const { searchParams, setParams } = useUrlParams();
  const id = useId();
  const current = searchParams.get(param);
  const value = current && options.some((option) => option.value === current) ? current : ANY;
  return (
    <FilterGroup legend={legend}>
      <RadioGroup
        value={value}
        onValueChange={(next) => setParams({ [param]: next === ANY ? null : next })}
        aria-label={legend}
        className="gap-2.5"
      >
        {[{ value: ANY, label: anyLabel }, ...options].map((option) => {
          const optionId = `${id}-${option.value}`;
          return (
            <div key={option.value} className="flex items-center gap-2">
              <RadioGroupItem id={optionId} value={option.value} />
              <Label htmlFor={optionId} className="font-normal text-foreground">
                {option.label}
              </Label>
            </div>
          );
        })}
      </RadioGroup>
    </FilterGroup>
  );
}

/** A searchable single choice (category, country). */
export function PickerFilter({
  legend,
  param,
  options,
  placeholder,
  searchPlaceholder,
}: {
  legend: string;
  param: string;
  options: PickerOption[];
  placeholder: string;
  searchPlaceholder: string;
}) {
  const { searchParams, setParams } = useUrlParams();
  const id = useId();
  const current = searchParams.get(param) ?? "";
  const value = options.some((option) => option.value === current) ? current : "";
  return (
    <div className="min-w-0 space-y-2.5">
      <Label htmlFor={id} className="type-label text-foreground">
        {legend}
      </Label>
      <SinglePicker
        id={id}
        options={options}
        value={value}
        onChange={(next) => setParams({ [param]: next || null })}
        clearable
        placeholder={placeholder}
        searchPlaceholder={searchPlaceholder}
        className="w-full"
      />
    </div>
  );
}

/** A searchable multiple choice (skills). */
export function MultiPickerFilter({
  legend,
  param,
  options,
  max,
  addLabel,
  searchPlaceholder,
}: {
  legend: string;
  param: string;
  options: PickerOption[];
  max: number;
  addLabel: string;
  searchPlaceholder: string;
}) {
  const { searchParams, setParams } = useUrlParams();
  const id = useId();
  const known = new Set(options.map((option) => option.value));
  const selected = readList(searchParams.get(param)).filter((value) => known.has(value));
  return (
    <div className="min-w-0 space-y-2.5">
      <Label htmlFor={id} className="type-label text-foreground">
        {legend}
      </Label>
      <MultiPicker
        id={id}
        options={options}
        value={selected}
        onChange={(next) => setParams({ [param]: next.length > 0 ? next.join(",") : null })}
        max={max}
        chips="below"
        addLabel={addLabel}
        searchPlaceholder={searchPlaceholder}
        className="w-full"
      />
    </div>
  );
}

/** A minimum and maximum in whole rupees, applied together. */
export function RupeeRangeFilter({
  legend,
  minParam,
  maxParam,
  hint,
}: {
  legend: string;
  minParam: string;
  maxParam: string;
  hint?: string;
}) {
  const { searchParams, setParams } = useUrlParams();
  const id = useId();
  const urlMin = searchParams.get(minParam) ?? "";
  const urlMax = searchParams.get(maxParam) ?? "";
  const [min, setMin] = useState(urlMin);
  const [max, setMax] = useState(urlMax);
  const [synced, setSynced] = useState(`${urlMin}|${urlMax}`);

  // Follow URL changes made elsewhere ("Clear filters", back button).
  if (`${urlMin}|${urlMax}` !== synced) {
    setSynced(`${urlMin}|${urlMax}`);
    setMin(urlMin);
    setMax(urlMax);
  }

  const clean = (value: string) => value.replace(/[^\d]/g, "").replace(/^0+(?=\d)/, "");
  const apply = () => {
    const lower = clean(min);
    const upper = clean(max);
    const swap = lower && upper && Number(lower) > Number(upper);
    setParams({ [minParam]: (swap ? upper : lower) || null, [maxParam]: (swap ? lower : upper) || null });
  };

  return (
    <FilterGroup legend={legend}>
      <form
        className="space-y-2"
        onSubmit={(event) => {
          event.preventDefault();
          apply();
        }}
      >
        <div className="grid grid-cols-2 gap-2">
          <div className="space-y-1">
            <Label htmlFor={`${id}-min`} className="type-caption font-normal text-muted-foreground">
              Minimum (₹)
            </Label>
            <Input
              id={`${id}-min`}
              inputMode="numeric"
              autoComplete="off"
              value={min}
              onChange={(event) => setMin(clean(event.target.value))}
              placeholder="Any"
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor={`${id}-max`} className="type-caption font-normal text-muted-foreground">
              Maximum (₹)
            </Label>
            <Input
              id={`${id}-max`}
              inputMode="numeric"
              autoComplete="off"
              value={max}
              onChange={(event) => setMax(clean(event.target.value))}
              placeholder="Any"
            />
          </div>
        </div>
        {hint ? <p className="type-caption text-muted-foreground">{hint}</p> : null}
        <Button type="submit" variant="outline" size="sm" className="w-full" disabled={min === urlMin && max === urlMax}>
          Apply {legend.toLowerCase()}
        </Button>
      </form>
    </FilterGroup>
  );
}

/** Removes every filter parameter of the panel (and the page number). */
export function ClearFiltersButton({ params, className }: { params: readonly string[]; className?: string }) {
  const { searchParams, setParams } = useUrlParams();
  const active = params.some((param) => searchParams.get(param));
  if (!active) return null;
  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      className={className}
      onClick={() => setParams(Object.fromEntries(params.map((param) => [param, null])))}
    >
      Clear filters
    </Button>
  );
}
