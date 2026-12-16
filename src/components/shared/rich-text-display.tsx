import { cn } from "@/lib/utils";

const CLAMPS = { 2: "line-clamp-2", 3: "line-clamp-3", 4: "line-clamp-4", 6: "line-clamp-6" } as const;

export interface RichTextDisplayProps {
  /** Plain text written by a user. Never HTML. */
  text: string;
  /** Show only the first N lines (previews and cards). */
  clamp?: keyof typeof CLAMPS;
  className?: string;
}

/** A line that starts with "- ", after any indentation, is a list item (nested items are shown flat). */
const LIST_ITEM = /^\s*- +(?=\S)/;

/** Part of a paragraph: lines of text as written, or a run of "- " lines. */
type Run = { kind: "text"; text: string } | { kind: "list"; items: string[] };

/** A paragraph's text lines and lists, in order ("Scope:\n- One\n- Two" is a line, then a list). */
function runsOf(paragraph: string): Run[] {
  const runs: Run[] = [];
  for (const line of paragraph.split("\n")) {
    const item = LIST_ITEM.exec(line);
    const last = runs[runs.length - 1];
    if (item) {
      const text = line.slice(item[0].length);
      if (last?.kind === "list") last.items.push(text);
      else runs.push({ kind: "list", items: [text] });
    } else if (last?.kind === "list" && /^\s+\S/.test(line)) {
      // An indented line under an item continues it, as in the card excerpt.
      last.items[last.items.length - 1] += `\n${line.trim()}`;
    } else if (last?.kind === "text") {
      last.text += `\n${line}`;
    } else {
      runs.push({ kind: "text", text: line });
    }
  }
  return runs;
}

/**
 * Renders user-written text safely: blank lines become paragraphs, lines that
 * start with "- " (indented or not) become a bulleted list, an indented line
 * under an item continues it, other line breaks and spacing are
 * preserved, nothing is interpreted as HTML or auto-linked. A clamped preview
 * keeps the text as written.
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
      {paragraphs.map((paragraph, index) => {
        const runs = runsOf(paragraph);
        if (!runs.some((run) => run.kind === "list")) {
          return (
            <p key={index} className="whitespace-pre-wrap">
              {paragraph}
            </p>
          );
        }
        return (
          <div key={index} className="space-y-1">
            {runs.map((run, runIndex) =>
              run.kind === "list" ? (
                <ul key={runIndex} className="list-disc space-y-1 pl-5">
                  {run.items.map((item, itemIndex) => (
                    <li key={itemIndex} className="whitespace-pre-wrap">
                      {item}
                    </li>
                  ))}
                </ul>
              ) : (
                <p key={runIndex} className="whitespace-pre-wrap">
                  {run.text}
                </p>
              ),
            )}
          </div>
        );
      })}
    </div>
  );
}
