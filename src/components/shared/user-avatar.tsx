import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { cn } from "@/lib/utils";

const SIZES = {
  xs: "size-5 text-[0.5625rem]",
  sm: "size-6 text-[0.625rem]",
  md: "size-8 text-xs",
  lg: "size-10 text-sm",
  xl: "size-14 text-lg",
  "2xl": "size-[4.5rem] text-[1.375rem]",
} as const;

export type UserAvatarSize = keyof typeof SIZES;

/** Muted tints (text ≥ 6.5:1 on its background). Order is fixed; never reorder. */
const TINTS = [
  "bg-[oklch(0.93_0.035_25)] text-[oklch(0.42_0.1_25)]",
  "bg-[oklch(0.94_0.04_70)] text-[oklch(0.43_0.08_70)]",
  "bg-[oklch(0.94_0.045_115)] text-[oklch(0.42_0.08_115)]",
  "bg-[oklch(0.93_0.04_160)] text-[oklch(0.41_0.08_160)]",
  "bg-[oklch(0.93_0.035_200)] text-[oklch(0.41_0.07_200)]",
  "bg-[oklch(0.93_0.035_245)] text-[oklch(0.42_0.09_245)]",
  "bg-[oklch(0.93_0.035_285)] text-[oklch(0.42_0.1_285)]",
  "bg-[oklch(0.93_0.035_330)] text-[oklch(0.42_0.1_330)]",
] as const;

/** Up to two initials from a display name: "Priya Raman" → "PR", "Ishaan" → "I". */
export function initialsOf(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const first = words[0];
  if (!first) return "?";
  const last = words.length > 1 ? words[words.length - 1] : undefined;
  const letters = [Array.from(first)[0], last ? Array.from(last)[0] : undefined].filter(
    (letter): letter is string => Boolean(letter),
  );
  return letters.join("").toLocaleUpperCase("en-IN");
}

/** Deterministic tint index for a seed (FNV-1a), so a person keeps their colour everywhere. */
export function tintIndexFor(seed: string): number {
  let hash = 0x811c9dc5;
  for (let index = 0; index < seed.length; index += 1) {
    hash ^= seed.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0) % TINTS.length;
}

export interface UserAvatarProps {
  name: string;
  src?: string | null;
  /** Stable seed for the fallback colour; defaults to the name. Pass the user id when available. */
  seed?: string;
  size?: UserAvatarSize;
  /** `square` for company logos. */
  shape?: "circle" | "square";
  className?: string;
}

/** Profile photo, or initials on a deterministic tint when there is no photo. */
export function UserAvatar({ name, src, seed, size = "md", shape = "circle", className }: UserAvatarProps) {
  const radius = shape === "square" ? "rounded-md after:rounded-md" : "rounded-full";
  return (
    <Avatar className={cn(SIZES[size], radius, className)}>
      {src ? <AvatarImage src={src} alt={name} className={cn(shape === "square" && "rounded-md")} /> : null}
      <AvatarFallback
        aria-label={src ? undefined : name}
        className={cn("font-medium select-none", TINTS[tintIndexFor(seed ?? name)], shape === "square" && "rounded-md")}
      >
        {initialsOf(name)}
      </AvatarFallback>
    </Avatar>
  );
}
