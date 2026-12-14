import { FlaskConicalIcon } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";

/** Shown whenever the admin console reads the demo scope (§17): demo numbers are simulated. */
export function DemoScopeNotice() {
  return (
    <Alert variant="info">
      <FlaskConicalIcon aria-hidden />
      <AlertTitle>Demo data</AlertTitle>
      <AlertDescription>
        These numbers come from the labelled demo records only. They are simulated activity, never real users or payments,
        and are never mixed with production numbers.
      </AlertDescription>
    </Alert>
  );
}
