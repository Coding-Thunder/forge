import { FlaskConicalIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

/** Marks Razorpay test-mode checkouts, payments and invoices (docs/ARCHITECTURE.md §21). */
export function TestModeBadge({ className }: { className?: string }) {
  return (
    <Badge variant="warning" className={cn("gap-1 uppercase tracking-wide", className)} title="Razorpay test mode: no real money moves">
      <FlaskConicalIcon aria-hidden />
      Test mode
    </Badge>
  );
}
