import "server-only";
import { lowerFirst } from "../content";

/** Template filling for demo writing: placeholders, articles and role capitalisation. */

/** Spoken-letter vowels: "an SEO specialist", "an HR consultant", but "a UX designer". */
const VOWEL_SOUND_LETTERS = new Set(["A", "E", "F", "H", "I", "L", "M", "N", "O", "R", "S", "X"]);
const CONSONANT_SOUND_PREFIXES = ["uni", "use", "usu", "eu", "one", "ubi"];
const SILENT_H_PREFIXES = ["hour", "honest", "honour"];

export function indefiniteArticle(phrase: string): "a" | "an" {
  // Letters only, so "UI/UX designer" is read as "UI".
  const word = /^[A-Za-z]+/.exec(phrase.trim().split(/[\s-]/)[0] ?? "")?.[0] ?? "";
  if (!word) return "a";
  if (word.length > 1 && word === word.toUpperCase() && /^[A-Z]+$/.test(word)) {
    return VOWEL_SOUND_LETTERS.has(word.charAt(0)) ? "an" : "a";
  }
  const lower = word.toLowerCase();
  if (SILENT_H_PREFIXES.some((prefix) => lower.startsWith(prefix))) return "an";
  if (CONSONANT_SOUND_PREFIXES.some((prefix) => lower.startsWith(prefix))) return "a";
  return /^[aeiou]/.test(lower) ? "an" : "a";
}

function startsSentence(before: string): boolean {
  const trimmed = before.trimEnd();
  return trimmed === "" || /[.!?:\n]$/.test(trimmed);
}

/** Placeholders holding a role or a skill name: lowercased mid-sentence (`lowerFirst`). */
const NAME_PLACEHOLDER = /^(?:role|[spt][1-3])$/;

/**
 * Replaces `{key}` placeholders. `{role}` and the skill placeholders ({s1}–{s3},
 * {t1}–{t3}, {p1}–{p3}) are lowercased in the middle of a sentence ("I'm a web
 * developer", "with endpoint management") unless they are names ("React",
 * "Adobe Photoshop"), and keep their capital at the start ("Web developer: …");
 * "a"/"an" before a placeholder is corrected for the value that replaces it.
 * Unknown placeholders are left as they are.
 */
export function fillTemplate(template: string, values: Readonly<Record<string, string>>): string {
  return template.replace(/(\b(?:a|an|A|An) )?\{(\w+)\}/g, (match: string, article: string | undefined, key: string, offset: number) => {
    const raw = values[key];
    if (raw === undefined) return match;
    const before = template.slice(0, offset);
    const value = NAME_PLACEHOLDER.test(key) && (article || !startsSentence(before)) ? lowerFirst(raw) : raw;
    if (!article) return value;
    const fixed = indefiniteArticle(value);
    const capital = article.charAt(0) === "A";
    return `${capital ? fixed.charAt(0).toUpperCase() + fixed.slice(1) : fixed} ${value}`;
  });
}

/** "we", "us", "our": how a company speaks. */
const TEAM_VOICE = /\b(?:we|we're|we've|we'll|we'd|us|our|ours|ourselves)\b/i;
/** "I", "me", "my": how a person hiring for themselves speaks. */
const OWN_VOICE = /\b(?:I|I'm|I've|I'll|I'd|[Mm]e|[Mm]y|[Mm]ine|[Mm]yself)\b/;

/**
 * Whether a line suits the client's voice: a person hiring for themselves (a
 * SOLO client) never says "we", and a company never says "I". Lines in
 * neither voice suit both.
 */
export function inClientVoice(line: string, solo: boolean): boolean {
  return solo ? !TEAM_VOICE.test(line) : !OWN_VOICE.test(line);
}

/** Text that names the client's own colleagues ("our sales team", "staff", "the hiring manager"): a person hiring for themselves has none. */
export const NAMES_A_TEAM = /\b(?:team|teams|staff|employees|colleagues|engineers|developers|managers?|departments?|leadership)\b/i;

export function yearsText(years: number): string {
  return years === 1 ? "1 year" : `${years} years`;
}

/** ASCII letters only, for email local parts ("D'Souza" → "dsouza", "Inès" → "ines"). */
export function asciiLetters(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z]/g, "");
}

/** Uppercases the first letter. */
export function capitalise(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}
