import type { SVGProps } from "react";
import { cn } from "@/lib/utils";

/**
 * FORGE brand: an original mark (a forged "F" whose middle arm is a detached
 * ember bar, the spark struck off the stem) and a geometric wordmark drawn
 * as paths, so it renders identically everywhere (app, icon, OG image).
 *
 * Tones:
 *   default  ink + ember, for light surfaces
 *   inverse  paper + bright ember, for dark (ink) surfaces
 *   mono     currentColor only, for single-colour contexts
 *
 * The mark is legible at 16 px; the wordmark at 10 px cap height.
 */

export type LogoTone = "default" | "inverse" | "mono";

/** Brand colours as literal values, for contexts without CSS (icon.svg, OG image). */
export const BRAND_COLORS = {
  ink: "#14171e",
  paper: "#f9fafb",
  ember: "#cd430c",
  emberBright: "#e7652c",
  graphite: "#616670",
} as const;

/** Mark geometry on a 32 x 32 grid. */
export const LOGO_MARK_PATHS = {
  frame: "M4 4H28L25.55 11H12V28H4Z",
  spark: "M15 14.5H24.2L22.1 20.5H15Z",
} as const;

/** Wordmark glyphs on a 20-unit cap height: path, advance width, gap after. */
const WORDMARK_GLYPHS = [
  { d: "M0 0H13.2L11.9 3.9H4.4V8.05H11L9.7 11.95H4.4V20H0Z", width: 13.2, gap: 2.3 },
  {
    d: "M6.5 0H9.5A6.5 6.5 0 0 1 16 6.5V13.5A6.5 6.5 0 0 1 9.5 20H6.5A6.5 6.5 0 0 1 0 13.5V6.5A6.5 6.5 0 0 1 6.5 0ZM6.8 3.9A2.4 2.4 0 0 0 4.4 6.3V13.7A2.4 2.4 0 0 0 6.8 16.1H9.2A2.4 2.4 0 0 0 11.6 13.7V6.3A2.4 2.4 0 0 0 9.2 3.9Z",
    width: 16,
    gap: 2.7,
  },
  {
    d: "M0 0H8.4A5.85 5.85 0 0 1 10.9 11.12L14.6 20H9.9L6.5 11.7H4.4V20H0ZM4.4 3.9V7.8H8.4A1.95 1.95 0 0 0 8.4 3.9Z",
    width: 14.6,
    gap: 2.5,
  },
  {
    d: "M6.5 0H9.5A6.5 6.5 0 0 1 15.95 5.7H11.45A2.4 2.4 0 0 0 9.2 3.9H6.8A2.4 2.4 0 0 0 4.4 6.3V13.7A2.4 2.4 0 0 0 6.8 16.1H9.2A2.4 2.4 0 0 0 11.6 13.7V12.9H8.4V9.3H16V13.5A6.5 6.5 0 0 1 9.5 20H6.5A6.5 6.5 0 0 1 0 13.5V6.5A6.5 6.5 0 0 1 6.5 0Z",
    width: 16,
    gap: 2.7,
  },
  { d: "M0 0H12.6L11.3 3.9H4.4V8.05H10.6L9.3 11.95H4.4V16.1H12.6L11.3 20H0Z", width: 12.6, gap: 0 },
] as const;

/** Glyphs positioned left to right, plus the total width (cap height is 20). */
export const WORDMARK_LAYOUT = (() => {
  let x = 0;
  const glyphs = WORDMARK_GLYPHS.map((glyph) => {
    const placed = { d: glyph.d, x: Math.round(x * 100) / 100 };
    x += glyph.width + glyph.gap;
    return placed;
  });
  return { glyphs, width: Math.round(x * 100) / 100, height: 20 };
})();

const FRAME_CLASS: Record<LogoTone, string> = {
  default: "fill-foreground",
  inverse: "fill-inverse-foreground",
  mono: "fill-current",
};

const SPARK_CLASS: Record<LogoTone, string> = {
  default: "fill-primary",
  inverse: "fill-ember-bright",
  mono: "fill-current",
};

type SvgProps = Omit<SVGProps<SVGSVGElement>, "children" | "viewBox">;

export interface LogoMarkProps extends SvgProps {
  /** Rendered size in px (square). */
  size?: number;
  tone?: LogoTone;
  /** Accessible name. Omit when the mark sits next to visible text. */
  title?: string;
}

export function LogoMark({ size = 24, tone = "default", title, className, ...props }: LogoMarkProps) {
  return (
    <svg
      viewBox="0 0 32 32"
      width={size}
      height={size}
      role={title ? "img" : undefined}
      aria-hidden={title ? undefined : true}
      focusable="false"
      className={cn("shrink-0", className)}
      {...props}
    >
      {title ? <title>{title}</title> : null}
      <path className={FRAME_CLASS[tone]} d={LOGO_MARK_PATHS.frame} />
      <path className={SPARK_CLASS[tone]} d={LOGO_MARK_PATHS.spark} />
    </svg>
  );
}

export interface WordmarkProps extends SvgProps {
  /** Cap height in px. */
  height?: number;
  tone?: LogoTone;
  title?: string;
}

export function Wordmark({ height = 14, tone = "default", title, className, ...props }: WordmarkProps) {
  const width = Math.round((WORDMARK_LAYOUT.width / WORDMARK_LAYOUT.height) * height * 100) / 100;
  return (
    <svg
      viewBox={`0 0 ${WORDMARK_LAYOUT.width} ${WORDMARK_LAYOUT.height}`}
      width={width}
      height={height}
      role={title ? "img" : undefined}
      aria-hidden={title ? undefined : true}
      focusable="false"
      className={cn("shrink-0", className)}
      {...props}
    >
      {title ? <title>{title}</title> : null}
      {WORDMARK_LAYOUT.glyphs.map((glyph) => (
        <path key={glyph.x} className={FRAME_CLASS[tone]} transform={`translate(${glyph.x} 0)`} d={glyph.d} />
      ))}
    </svg>
  );
}

export interface LogoProps {
  /** Mark size in px; the wordmark scales with it. */
  size?: number;
  tone?: LogoTone;
  /** Show the wordmark next to the mark (default true). */
  wordmark?: boolean;
  /** Accessible name; set `decorative` when a visible label is adjacent. */
  label?: string;
  decorative?: boolean;
  className?: string;
}

/** Mark + wordmark lockup. Exposes "FORGE" as its accessible name by default. */
export function Logo({
  size = 24,
  tone = "default",
  wordmark = true,
  label = "FORGE",
  decorative = false,
  className,
}: LogoProps) {
  return (
    <span
      role={decorative ? undefined : "img"}
      aria-label={decorative ? undefined : label}
      aria-hidden={decorative ? true : undefined}
      className={cn("inline-flex shrink-0 items-center", className)}
      style={{ gap: Math.round(size * 0.34) }}
    >
      <LogoMark size={size} tone={tone} />
      {wordmark ? <Wordmark height={Math.round(size * 0.56 * 10) / 10} tone={tone} /> : null}
    </span>
  );
}
