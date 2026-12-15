"use client";

import type { PickerOption } from "@/components/forms/option-picker";
import { Separator } from "@/components/ui/separator";
import {
  BUDGET_TYPE_LABELS,
  BUDGET_TYPES,
  ENGAGEMENT_TYPE_LABELS,
  ENGAGEMENT_TYPES,
  EXPERIENCE_LEVEL_LABELS,
  EXPERIENCE_LEVELS,
  JOB_DURATION_LABELS,
  JOB_DURATIONS,
} from "@/lib/domain/enums";
import { cn } from "@/lib/utils";
import { JOB_SEARCH_PARAMS, POSTED_WITHIN, POSTED_WITHIN_LABELS, SEARCH_SKILLS_MAX } from "@/lib/validation/marketplace";
import { CheckboxFilter, ClearFiltersButton, MultiPickerFilter, PickerFilter, RadioFilter, RupeeRangeFilter } from "./filter-fields";

export interface JobFiltersProps {
  /** Categories by slug. */
  categories: PickerOption[];
  /** Skills by slug, grouped by category. */
  skills: PickerOption[];
  className?: string;
}

/** Every job filter parameter (cleared together); the search box and sort are separate. */
export const JOB_FILTER_PARAMS = [
  JOB_SEARCH_PARAMS.category,
  JOB_SEARCH_PARAMS.skills,
  JOB_SEARCH_PARAMS.budgetType,
  JOB_SEARCH_PARAMS.budgetMin,
  JOB_SEARCH_PARAMS.budgetMax,
  JOB_SEARCH_PARAMS.experience,
  JOB_SEARCH_PARAMS.duration,
  JOB_SEARCH_PARAMS.engagement,
  JOB_SEARCH_PARAMS.postedWithin,
] as const;

/** The job search filter panel (URL-driven), used in the sidebar and the mobile sheet. */
export function JobFilters({ categories, skills, className }: JobFiltersProps) {
  return (
    <div className={cn("space-y-5", className)}>
      <div className="flex items-center justify-between gap-2">
        <h2 className="type-title-4 text-foreground">Filters</h2>
        <ClearFiltersButton params={JOB_FILTER_PARAMS} className="-mr-2" />
      </div>
      <PickerFilter
        legend="Category"
        param={JOB_SEARCH_PARAMS.category}
        options={categories}
        placeholder="All categories"
        searchPlaceholder="Search categories"
      />
      <MultiPickerFilter
        legend="Skills"
        param={JOB_SEARCH_PARAMS.skills}
        options={skills}
        max={SEARCH_SKILLS_MAX}
        addLabel="Add skill"
        searchPlaceholder="Search skills"
      />
      <Separator />
      <RadioFilter
        legend="Budget type"
        param={JOB_SEARCH_PARAMS.budgetType}
        anyLabel="Any budget type"
        options={BUDGET_TYPES.map((value) => ({ value, label: BUDGET_TYPE_LABELS[value] }))}
      />
      <RupeeRangeFilter
        legend="Budget"
        minParam={JOB_SEARCH_PARAMS.budgetMin}
        maxParam={JOB_SEARCH_PARAMS.budgetMax}
        hint="For hourly jobs, this filters by the hourly rate."
      />
      <Separator />
      <CheckboxFilter
        legend="Experience level"
        param={JOB_SEARCH_PARAMS.experience}
        options={EXPERIENCE_LEVELS.map((value) => ({ value, label: EXPERIENCE_LEVEL_LABELS[value] }))}
      />
      <CheckboxFilter
        legend="Project length"
        param={JOB_SEARCH_PARAMS.duration}
        options={JOB_DURATIONS.map((value) => ({ value, label: JOB_DURATION_LABELS[value] }))}
      />
      <CheckboxFilter
        legend="Engagement"
        param={JOB_SEARCH_PARAMS.engagement}
        options={ENGAGEMENT_TYPES.map((value) => ({ value, label: ENGAGEMENT_TYPE_LABELS[value] }))}
      />
      <Separator />
      <RadioFilter
        legend="Posted"
        param={JOB_SEARCH_PARAMS.postedWithin}
        anyLabel="Any time"
        options={POSTED_WITHIN.map((value) => ({ value, label: POSTED_WITHIN_LABELS[value] }))}
      />
    </div>
  );
}
