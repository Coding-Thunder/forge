"use client";

import { Container } from "@/components/shared/container";
import { RouteError, type RouteErrorProps } from "@/components/layout/route-error";

/** Errors in public and marketplace pages render between the site header and footer. */
export default function PublicError(props: RouteErrorProps) {
  return (
    <Container size="md" className="py-8">
      <RouteError {...props} />
    </Container>
  );
}
