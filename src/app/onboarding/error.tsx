"use client";

import { RouteError, type RouteErrorProps } from "@/components/layout/route-error";

/** Errors in the setup wizard render inside its frame, so the header (and Sign out) stays usable. */
export default function OnboardingError(props: RouteErrorProps) {
  return <RouteError {...props} />;
}
