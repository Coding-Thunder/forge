import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

export const SIMULATED_MONEY_CAPTION = "Sample amounts from FORGE's simulated marketplace. No money moved.";

/** Marks amounts from FORGE's simulated marketplace (§17): never earned or paid. */
export function SimulatedBadge({ className }: { className?: string }) {
  return (
    <Badge variant="muted" className={cn("font-normal", className)} title="Sample amount from FORGE's simulated marketplace. No money moved.">
      Simulated
    </Badge>
  );
}
