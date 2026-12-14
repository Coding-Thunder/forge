import { ErrorState } from "@/components/shared/error-state";

/** A dashboard section that could not be loaded; the rest of the page still works. */
export function SectionError({ what, className }: { what: string; className?: string }) {
  return (
    <ErrorState
      title={`Your ${what} could not be loaded`}
      description="The rest of your dashboard is up to date. Refresh the page to try again."
      className={className ?? "py-8"}
    />
  );
}
