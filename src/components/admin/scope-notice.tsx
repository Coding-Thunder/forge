import { FlaskConicalIcon } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";

/**
 * Shown whenever the admin console reads the sample scope (§17): sample
 * activity is simulated. It speaks of the activity figures only, because
 * /admin also shows the marketplace inventory, genuine and sample side by side.
 */
export function DemoScopeNotice() {
  return (
    <Alert variant="info">
      <FlaskConicalIcon aria-hidden />
      <AlertTitle>Sample data</AlertTitle>
      <AlertDescription>
        The activity figures in this view come from the labelled sample records only. They are simulated activity, never real
        users or payments, and are never mixed with genuine numbers. Money and membership figures do not apply to sample data.
      </AlertDescription>
    </Alert>
  );
}
