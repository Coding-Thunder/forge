import { cn } from "@/lib/utils";

const CLAMPS = { 2: "line-clamp-2", 3: "line-clamp-3", 4: "line-clamp-4", 6: "line-clamp-6" } as const;

export interface RichTextDisplayProps {
  /** Plain text written by a user. Never HTML. */
  text: string;
  /** Show only the first N lines (previews and cards). */
  clamp?: keyof typeof CLAMPS;
  className?: string;
}

/**
 * Renders user-written text safely: blank lines become paragraphs, single line
 * breaks and spacing are preserved, nothing is interpreted as HTML or
 * auto-linked.
 */
export function RichTextDisplay({ text, clamp, className }: RichTextDisplayProps) {
  const normalised = text.replace(/\r\n?/g, "\n").trim();
  if (!normalised) return null;

  if (clamp) {
    return <p className={cn("whitespace-pre-line break-words text-pretty", CLAMPS[clamp], className)}>{normalised}</p>;
  }

  const paragraphs = normalised.split(/\n{2,}/);
  return (
    <div data-slot="rich-text" className={cn("space-y-3 break-words text-pretty", className)}>
      {paragraphs.map((paragraph, index) => (
        <p key={index} className="whitespace-pre-wrap">
          {paragraph}
        </p>
      ))}
    </div>
  );
}
