"use client";

import { useMemo, useState } from "react";
import type * as React from "react";
import { ChevronsUpDownIcon, XIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";

export interface PickerOption {
  value: string;
  label: string;
  /** Options with a group are listed under that heading (e.g. the skill's category). */
  group?: string;
  disabled?: boolean;
}

interface PickerBaseProps {
  id?: string;
  options: PickerOption[];
  placeholder?: string;
  searchPlaceholder?: string;
  emptyText?: string;
  disabled?: boolean;
  invalid?: boolean;
  describedBy?: string;
  onBlur?: () => void;
  triggerRef?: React.Ref<HTMLButtonElement>;
  className?: string;
}

function groupOptions(options: PickerOption[]): { heading: string | null; options: PickerOption[] }[] {
  const groups = new Map<string, PickerOption[]>();
  for (const option of options) {
    const key = option.group ?? "";
    const list = groups.get(key);
    if (list) list.push(option);
    else groups.set(key, [option]);
  }
  return Array.from(groups, ([heading, list]) => ({ heading: heading || null, options: list }));
}

function PickerList({
  options,
  isChecked,
  isDisabled,
  onSelect,
  searchPlaceholder,
  emptyText,
  notice,
}: {
  options: PickerOption[];
  isChecked: (value: string) => boolean;
  isDisabled: (option: PickerOption) => boolean;
  onSelect: (value: string) => void;
  searchPlaceholder: string;
  emptyText: string;
  notice?: React.ReactNode;
}) {
  const groups = useMemo(() => groupOptions(options), [options]);
  return (
    <Command>
      <CommandInput placeholder={searchPlaceholder} />
      {notice ? <p className="px-2.5 pt-2 type-caption text-muted-foreground">{notice}</p> : null}
      <CommandList>
        <CommandEmpty>{emptyText}</CommandEmpty>
        {groups.map((group) => (
          <CommandGroup key={group.heading ?? "options"} heading={group.heading ?? undefined}>
            {group.options.map((option) => (
              <CommandItem
                key={option.value}
                value={option.value}
                keywords={[option.label, option.group ?? ""]}
                disabled={isDisabled(option)}
                data-checked={isChecked(option.value)}
                onSelect={() => onSelect(option.value)}
              >
                {option.label}
              </CommandItem>
            ))}
          </CommandGroup>
        ))}
      </CommandList>
    </Command>
  );
}

export interface MultiPickerProps extends PickerBaseProps {
  value: string[];
  onChange: (value: string[]) => void;
  /** Maximum number of selections. */
  max?: number;
  /** `inside`: chips in the trigger (short lists). `below`: an "Add" button with chips underneath (skills). */
  chips?: "inside" | "below";
  addLabel?: string;
}

/** Searchable multi-select with removable chips. */
export function MultiPicker({
  id,
  options,
  value,
  onChange,
  max,
  chips = "inside",
  addLabel = "Add",
  placeholder = "Select options",
  searchPlaceholder = "Search",
  emptyText = "No matches.",
  disabled,
  invalid,
  describedBy,
  onBlur,
  triggerRef,
  className,
}: MultiPickerProps) {
  const [open, setOpen] = useState(false);
  const labels = useMemo(() => new Map(options.map((option) => [option.value, option.label])), [options]);
  const atMax = max !== undefined && value.length >= max;

  const toggle = (selected: string) => {
    if (value.includes(selected)) onChange(value.filter((item) => item !== selected));
    else if (!atMax) onChange([...value, selected]);
  };
  const remove = (selected: string) => onChange(value.filter((item) => item !== selected));

  const chipList =
    value.length > 0 ? (
      <ul className="flex flex-wrap gap-1.5" aria-label="Selected">
        {value.map((selected) => (
          <li key={selected}>
            <Badge variant="secondary" className="h-6 gap-1 pr-0.5 pl-2 font-normal">
              {labels.get(selected) ?? selected}
              <button
                type="button"
                disabled={disabled}
                onClick={(event) => {
                  event.stopPropagation();
                  remove(selected);
                }}
                className="flex size-4.5 items-center justify-center rounded-sm text-muted-foreground hover:bg-foreground/10 hover:text-foreground disabled:pointer-events-none"
                aria-label={`Remove ${labels.get(selected) ?? selected}`}
              >
                <XIcon className="size-3" aria-hidden />
              </button>
            </Badge>
          </li>
        ))}
      </ul>
    ) : null;

  return (
    <div className={cn("space-y-2", className)}>
      <Popover
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          if (!next) onBlur?.();
        }}
      >
        <PopoverTrigger asChild>
          <Button
            id={id}
            ref={triggerRef}
            type="button"
            variant="outline"
            role="combobox"
            aria-expanded={open}
            aria-invalid={invalid || undefined}
            aria-describedby={describedBy}
            disabled={disabled}
            className={cn(
              "w-full justify-between border-input font-normal aria-invalid:border-destructive",
              chips === "below" && "w-auto",
              chips === "inside" && value.length > 0 && "h-auto min-h-8 py-1",
            )}
          >
            {chips === "inside" ? (
              value.length > 0 ? (
                <span className="flex min-w-0 flex-wrap gap-1">
                  {value.map((selected) => (
                    <Badge key={selected} variant="secondary" className="font-normal">
                      {labels.get(selected) ?? selected}
                    </Badge>
                  ))}
                </span>
              ) : (
                <span className="truncate text-muted-foreground">{placeholder}</span>
              )
            ) : (
              <span>{addLabel}</span>
            )}
            <ChevronsUpDownIcon className="text-muted-foreground" aria-hidden />
          </Button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-(--radix-popover-trigger-width) min-w-64 p-0">
          <PickerList
            options={options}
            isChecked={(candidate) => value.includes(candidate)}
            isDisabled={(option) => Boolean(option.disabled) || (atMax && !value.includes(option.value))}
            onSelect={toggle}
            searchPlaceholder={searchPlaceholder}
            emptyText={emptyText}
            notice={atMax && max !== undefined ? `You have chosen the maximum of ${max}. Remove one to add another.` : undefined}
          />
        </PopoverContent>
      </Popover>
      {chips === "below" ? chipList : null}
      {chips === "inside" && value.length > 0 ? (
        <Button type="button" variant="link" size="xs" className="h-auto px-0 text-muted-foreground" onClick={() => onChange([])} disabled={disabled}>
          Clear selection
        </Button>
      ) : null}
    </div>
  );
}

export interface SinglePickerProps extends PickerBaseProps {
  value: string;
  onChange: (value: string) => void;
  /** Offer "Clear" to return to no selection. */
  clearable?: boolean;
}

/** Searchable single select (combobox). */
export function SinglePicker({
  id,
  options,
  value,
  onChange,
  clearable = false,
  placeholder = "Select an option",
  searchPlaceholder = "Search",
  emptyText = "No matches.",
  disabled,
  invalid,
  describedBy,
  onBlur,
  triggerRef,
  className,
}: SinglePickerProps) {
  const [open, setOpen] = useState(false);
  const selected = options.find((option) => option.value === value);
  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) onBlur?.();
      }}
    >
      <PopoverTrigger asChild>
        <Button
          id={id}
          ref={triggerRef}
          type="button"
          variant="outline"
          role="combobox"
          aria-expanded={open}
          aria-invalid={invalid || undefined}
          aria-describedby={describedBy}
          disabled={disabled}
          className={cn("w-full justify-between border-input font-normal aria-invalid:border-destructive", className)}
        >
          <span className={cn("truncate", !selected && "text-muted-foreground")}>{selected ? selected.label : placeholder}</span>
          <ChevronsUpDownIcon className="text-muted-foreground" aria-hidden />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-(--radix-popover-trigger-width) min-w-64 p-0">
        <PickerList
          options={options}
          isChecked={(candidate) => candidate === value}
          isDisabled={(option) => Boolean(option.disabled)}
          onSelect={(next) => {
            onChange(next === value && clearable ? "" : next);
            setOpen(false);
          }}
          searchPlaceholder={searchPlaceholder}
          emptyText={emptyText}
        />
        {clearable && value ? (
          <div className="border-t p-1">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="w-full justify-start text-muted-foreground"
              onClick={() => {
                onChange("");
                setOpen(false);
              }}
            >
              <XIcon data-icon="inline-start" aria-hidden />
              Clear selection
            </Button>
          </div>
        ) : null}
      </PopoverContent>
    </Popover>
  );
}

