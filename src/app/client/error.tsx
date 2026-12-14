"use client";

import { RouteError, type RouteErrorProps } from "@/components/layout/route-error";

/** Errors in client pages render inside the app shell, so the navigation stays usable. */
export default function ClientError(props: RouteErrorProps) {
  return <RouteError {...props} />;
}
