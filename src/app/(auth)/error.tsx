"use client";

import { RouteError, type RouteErrorProps } from "@/components/layout/route-error";

/** Errors in the sign-in and account pages render inside the auth frame, so its links stay usable. */
export default function AuthError(props: RouteErrorProps) {
  return <RouteError {...props} />;
}
