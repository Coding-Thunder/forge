"use client";

import { useEffect, useRef, useState } from "react";
import { CheckIcon, CopyIcon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

export interface CopyButtonProps {
  value: string;
  /** Accessible name and tooltip, e.g. "Copy invoice number". */
  label?: string;
  /** Show the label next to the icon instead of only in the tooltip. */
  showLabel?: boolean;
  size?: "xs" | "sm" | "default";
  variant?: "ghost" | "outline";
  className?: string;
}

/** Copies a value to the clipboard and confirms with a check mark. */
export function CopyButton({
  value,
  label = "Copy",
  showLabel = false,
  size = "sm",
  variant = "ghost",
  className,
}: CopyButtonProps) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (timer.current !== null) window.clearTimeout(timer.current);
    },
    [],
  );

  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      if (timer.current !== null) window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setCopied(false), 1800);
    } catch {
      toast.error("Could not copy. Select the text and copy it manually.");
    }
  }

  const Icon = copied ? CheckIcon : CopyIcon;
  const iconSize = showLabel ? size : size === "default" ? "icon" : size === "xs" ? "icon-xs" : "icon-sm";
  const button = (
    <Button
      type="button"
      variant={variant}
      size={iconSize}
      onClick={copy}
      aria-label={showLabel ? undefined : label}
      className={cn(copied && "text-success", className)}
    >
      <Icon aria-hidden data-icon={showLabel ? "inline-start" : undefined} />
      {showLabel ? <span>{copied ? "Copied" : label}</span> : null}
      <span className="sr-only" aria-live="polite">
        {copied ? "Copied to clipboard" : ""}
      </span>
    </Button>
  );

  if (showLabel) return button;
  return (
    <Tooltip>
      <TooltipTrigger asChild>{button}</TooltipTrigger>
      <TooltipContent>{copied ? "Copied" : label}</TooltipContent>
    </Tooltip>
  );
}
