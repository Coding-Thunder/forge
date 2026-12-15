"use client";

import { useId, useState } from "react";
import Form from "next/form";
import { SearchIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { SEARCH_QUERY_MAX_LENGTH } from "@/lib/validation/marketplace";
import { cn } from "@/lib/utils";

type SearchTarget = "jobs" | "talent";

const TARGETS = {
  jobs: { action: "/jobs", label: "Search jobs", placeholder: "Search jobs, e.g. React developer or logo design" },
  talent: { action: "/freelancers", label: "Search freelancers", placeholder: "Search freelancers, e.g. UX researcher or Python" },
} as const;

/**
 * The home page search: a Jobs/Talent toggle and one query box that opens
 * `/jobs?q=` or `/freelancers?q=` (the marketplace asks visitors to sign in
 * and non-members to choose a membership first, §18).
 */
export function MarketplaceSearch({ className }: { className?: string }) {
  const [target, setTarget] = useState<SearchTarget>("jobs");
  const inputId = useId();
  const config = TARGETS[target];

  return (
    // The hero is dark with light text; the toggle and the query box are light cards, so they take the card's text colour
    // (inputs inherit colour, so without it typed text and the unselected option would be white on white).
    <Form action={config.action} role="search" aria-label="Search the marketplace" className={cn("space-y-3 text-card-foreground", className)}>
      <ToggleGroup
        type="single"
        value={target}
        onValueChange={(value) => {
          if (value === "jobs" || value === "talent") setTarget(value);
        }}
        aria-label="Search for"
        variant="outline"
        spacing={0}
        className="bg-card"
      >
        <ToggleGroupItem value="jobs" className="px-4 data-[state=on]:bg-foreground data-[state=on]:text-background">
          Jobs
        </ToggleGroupItem>
        <ToggleGroupItem value="talent" className="px-4 data-[state=on]:bg-foreground data-[state=on]:text-background">
          Talent
        </ToggleGroupItem>
      </ToggleGroup>
      <div className="flex flex-col gap-2 sm:flex-row">
        <label htmlFor={inputId} className="sr-only">
          {config.label}
        </label>
        <InputGroup className="h-10 bg-card sm:flex-1">
          <InputGroupAddon>
            <SearchIcon aria-hidden />
          </InputGroupAddon>
          <InputGroupInput
            id={inputId}
            type="search"
            name="q"
            placeholder={config.placeholder}
            autoComplete="off"
            enterKeyHint="search"
            maxLength={SEARCH_QUERY_MAX_LENGTH}
            className="[&::-webkit-search-cancel-button]:appearance-none"
          />
        </InputGroup>
        <Button type="submit" size="xl">
          Search
        </Button>
      </div>
    </Form>
  );
}
