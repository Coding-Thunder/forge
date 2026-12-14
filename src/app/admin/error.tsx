"use client";

import { RouteError, type RouteErrorProps } from "@/components/layout/route-error";

/** Errors in admin console pages render inside the app shell, so the navigation stays usable. */
export default function AdminError(props: RouteErrorProps) {
  return <RouteError {...props} />;
}
