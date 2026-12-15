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
 * Member-facing pages never show it: they mark each sample with `SampleBadge`
 * and explain samples in the site notice (DemoEnvironmentBanner).
 */
export function DemoBadge({ label = "Sample", className }: DemoBadgeProps) {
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
