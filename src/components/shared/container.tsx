import type * as React from "react";
import { cn } from "@/lib/utils";

const CONTAINER_WIDTHS = {
  sm: "max-w-2xl",
  md: "max-w-4xl",
  lg: "max-w-6xl",
  xl: "max-w-7xl",
  full: "max-w-none",
} as const;

export type ContainerSize = keyof typeof CONTAINER_WIDTHS;

/**
 * Centred, padded content column. Public pages wrap each section's content in
 * it; app pages do not need it because AppShell already applies one.
 */
export function Container({
  size = "xl",
  className,
  ...props
}: React.ComponentProps<"div"> & { size?: ContainerSize }) {
  return (
    <div
      data-slot="container"
      className={cn("mx-auto w-full px-4 sm:px-6 lg:px-8", CONTAINER_WIDTHS[size], className)}
      {...props}
    />
  );
}
