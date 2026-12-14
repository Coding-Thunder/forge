"use client";

import type { PickerOption } from "@/components/forms/option-picker";
import { Separator } from "@/components/ui/separator";
import { AVAILABILITY_LABELS, AVAILABILITY_STATUSES, EXPERIENCE_LEVEL_LABELS, EXPERIENCE_LEVELS } from "@/lib/domain/enums";
import { cn } from "@/lib/utils";
import { FREELANCER_SEARCH_PARAMS, SEARCH_SKILLS_MAX } from "@/lib/validation/marketplace";
import { CheckboxFilter, ClearFiltersButton, MultiPickerFilter, PickerFilter, RupeeRangeFilter } from "./filter-fields";

export interface FreelancerFiltersProps {
  categories: PickerOption[];
  skills: PickerOption[];
  /** Countries of listed freelancers. */
  countries: string[];
  className?: string;
}

/** Every directory filter parameter (cleared together); the search box and sort are separate. */
export const FREELANCER_FILTER_PARAMS = [
  FREELANCER_SEARCH_PARAMS.category,
  FREELANCER_SEARCH_PARAMS.skills,
  FREELANCER_SEARCH_PARAMS.experience,
  FREELANCER_SEARCH_PARAMS.rateMin,
  FREELANCER_SEARCH_PARAMS.rateMax,
  FREELANCER_SEARCH_PARAMS.availability,
  FREELANCER_SEARCH_PARAMS.country,
] as const;

/** The freelancer directory filter panel (URL-driven), used in the sidebar and the mobile sheet. */
export function FreelancerFilters({ categories, skills, countries, className }: FreelancerFiltersProps) {
  return (
    <div className={cn("space-y-5", className)}>
      <div className="flex items-center justify-between gap-2">
        <h2 className="type-title-4 text-foreground">Filters</h2>
        <ClearFiltersButton params={FREELANCER_FILTER_PARAMS} className="-mr-2" />
      </div>
      <PickerFilter
        legend="Category"
        param={FREELANCER_SEARCH_PARAMS.category}
        options={categories}
        placeholder="All categories"
        searchPlaceholder="Search categories"
      />
      <MultiPickerFilter
        legend="Skills"
        param={FREELANCER_SEARCH_PARAMS.skills}
        options={skills}
        max={SEARCH_SKILLS_MAX}
        addLabel="Add skill"
        searchPlaceholder="Search skills"
      />
      <Separator />
      <RupeeRangeFilter
        legend="Hourly rate"
        minParam={FREELANCER_SEARCH_PARAMS.rateMin}
        maxParam={FREELANCER_SEARCH_PARAMS.rateMax}
      />
      <CheckboxFilter
        legend="Experience level"
        param={FREELANCER_SEARCH_PARAMS.experience}
        options={EXPERIENCE_LEVELS.map((value) => ({ value, label: EXPERIENCE_LEVEL_LABELS[value] }))}
      />
      <CheckboxFilter
        legend="Availability"
        param={FREELANCER_SEARCH_PARAMS.availability}
        options={AVAILABILITY_STATUSES.map((value) => ({ value, label: AVAILABILITY_LABELS[value] }))}
      />
      {countries.length > 0 ? (
        <>
          <Separator />
          <PickerFilter
            legend="Country"
            param={FREELANCER_SEARCH_PARAMS.country}
            options={countries.map((country) => ({ value: country, label: country }))}
            placeholder="Any country"
            searchPlaceholder="Search countries"
          />
        </>
      ) : null}
    </div>
  );
}
