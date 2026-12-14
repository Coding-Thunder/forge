import { FlaskConicalIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

export interface DemoBadgeProps {
  /** Visible text. */
  label?: string;
  className?: string;
}

/**
 * Admin use only (§17): marks demo records in the admin console's tables,
 * detail pages and filters so staff can always tell demo from real records.
 * Member-facing pages never show it: the DemoEnvironmentBanner discloses the
 * simulated marketplace once, and the few honest captions ("Sample review",
 * "Simulated", "Sample profile") belong to the feature components.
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
