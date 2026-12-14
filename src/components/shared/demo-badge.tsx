import { FlaskConicalIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

export interface DemoBadgeProps {
  /** Visible text. Use "Demo review" on reviews and "Demo listing" on job cards where helpful. */
  label?: string;
  className?: string;
}

/**
 * Marks sample data. Render it next to every demo entity (jobs, profiles,
 * reviews, amounts) so demo content is never mistaken for real activity.
 */
export function DemoBadge({ label = "Demo", className }: DemoBadgeProps) {
  return (
    <Badge
      variant="outline"
      title="Sample data for demonstration. Not real activity."
      className={cn("gap-1 border-dashed border-info/45 bg-info-soft/60 text-info", className)}
    >
      <FlaskConicalIcon aria-hidden />
      {label}
    </Badge>
  );
}
