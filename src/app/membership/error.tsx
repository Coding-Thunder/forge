"use client";

import { RouteError, type RouteErrorProps } from "@/components/layout/route-error";

/** Errors in the membership pages render inside their frame, so the header stays usable. */
export default function MembershipError(props: RouteErrorProps) {
  return <RouteError {...props} />;
}
