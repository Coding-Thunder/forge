"use client";

import { useEffect, useRef, useState } from "react";
import { SearchIcon, XIcon } from "lucide-react";
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from "@/components/ui/input-group";
import { Spinner } from "@/components/ui/spinner";
import { useUrlParams } from "@/components/shared/use-url-params";
import { cn } from "@/lib/utils";

export interface SearchInputProps {
  /** Query parameter to write (default `q`). */
  param?: string;
  placeholder?: string;
  /** Accessible name. */
  label?: string;
  debounceMs?: number;
  maxLength?: number;
  className?: string;
}

/**
 * URL-driven search box: typing updates `?q=` after a short pause (and
 * immediately on Enter), resetting `page`. The page reads the parameter and
 * runs the query on the server.
 */
export function SearchInput({
  param = "q",
  placeholder = "Search",
  label = "Search",
  debounceMs = 300,
  maxLength = 200,
  className,
}: SearchInputProps) {
  const { searchParams, setParams, isPending } = useUrlParams();
  const urlValue = searchParams.get(param) ?? "";
  const [value, setValue] = useState(urlValue);
  const [syncedUrlValue, setSyncedUrlValue] = useState(urlValue);
  const [submitted, setSubmitted] = useState<string | null>(null);
  const timer = useRef<number | null>(null);

  // Follow URL changes made elsewhere (back button, "Clear filters"), but not our own.
  if (urlValue !== syncedUrlValue) {
    setSyncedUrlValue(urlValue);
    if (urlValue !== submitted) setValue(urlValue);
  }

  useEffect(
    () => () => {
      if (timer.current !== null) window.clearTimeout(timer.current);
    },
    [],
  );

  function commit(next: string) {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = null;
    const trimmed = next.trim();
    setSubmitted(trimmed);
    setParams({ [param]: trimmed || null });
  }

  function schedule(next: string) {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => commit(next), debounceMs);
  }

  return (
    <form
      role="search"
      className={cn("w-full sm:max-w-xs", className)}
      onSubmit={(event) => {
        event.preventDefault();
        commit(value);
      }}
    >
      <InputGroup>
        <InputGroupAddon>
          <SearchIcon aria-hidden />
        </InputGroupAddon>
        <InputGroupInput
          type="search"
          name={param}
          value={value}
          maxLength={maxLength}
          placeholder={placeholder}
          aria-label={label}
          autoComplete="off"
          enterKeyHint="search"
          className="[&::-webkit-search-cancel-button]:appearance-none"
          onChange={(event) => {
            setValue(event.target.value);
            schedule(event.target.value);
          }}
        />
        {isPending || value ? (
          <InputGroupAddon align="inline-end">
            {isPending ? <Spinner className="size-3.5" aria-label="Searching" /> : null}
            {value ? (
              <InputGroupButton
                size="icon-xs"
                aria-label="Clear search"
                onClick={() => {
                  setValue("");
                  commit("");
                }}
              >
                <XIcon aria-hidden />
              </InputGroupButton>
            ) : null}
          </InputGroupAddon>
        ) : null}
      </InputGroup>
    </form>
  );
}
