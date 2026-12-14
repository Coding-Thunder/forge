"use client";

import { RouteError, type RouteErrorProps } from "@/components/layout/route-error";

/** Errors in freelancer pages render inside the app shell, so the navigation stays usable. */
export default function DashboardError(props: RouteErrorProps) {
  return <RouteError {...props} />;
}
