import { SAMPLE_LABEL, SAMPLE_TOOLTIP } from "@/components/marketplace/sample-copy";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

export interface SampleBadgeProps {
  /** Visible text: "Sample", or a variant from sample-copy such as "Sample listing". */
  label?: string;
  className?: string;
}

/**
 * Marks one seeded sample wherever members and visitors see it: a job, a
 * profile, a client, a review or an amount (docs/ARCHITECTURE.md §17).
 * Render it from the record's own `isDemo`, never from the disclosure
 * setting, and next to a heading or link rather than inside it, so headings
 * and link names stay exactly the person's or the job's name. Admin tables
 * mark demo records with `DemoBadge` instead. Server-safe.
 */
export function SampleBadge({ label = SAMPLE_LABEL, className }: SampleBadgeProps) {
  return (
    <Badge variant="outline" title={SAMPLE_TOOLTIP} className={cn("font-normal text-muted-foreground", className)}>
      {label}
    </Badge>
  );
}
