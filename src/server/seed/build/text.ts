import "server-only";
import { lowerFirst } from "../content";

/** Template filling for demo writing: placeholders, articles and role capitalisation. */

/** Spoken-letter vowels: "an SEO specialist", "an HR consultant", but "a UX designer". */
const VOWEL_SOUND_LETTERS = new Set(["A", "E", "F", "H", "I", "L", "M", "N", "O", "R", "S", "X"]);
const CONSONANT_SOUND_PREFIXES = ["uni", "use", "usu", "eu", "one", "ubi"];
const SILENT_H_PREFIXES = ["hour", "honest", "honour"];

export function indefiniteArticle(phrase: string): "a" | "an" {
  const word = phrase.trim().split(/[\s-]/)[0] ?? "";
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

/**
 * Replaces `{key}` placeholders. `{role}` is lowercased in the middle of a
 * sentence ("I'm a web developer") and keeps its capital at the start
 * ("Web developer: …"); "a"/"an" before a placeholder is corrected for the
 * value that replaces it. Unknown placeholders are left as they are.
 */
export function fillTemplate(template: string, values: Readonly<Record<string, string>>): string {
  return template.replace(/(\b(?:a|an|A|An) )?\{(\w+)\}/g, (match: string, article: string | undefined, key: string, offset: number) => {
    const raw = values[key];
    if (raw === undefined) return match;
    const before = template.slice(0, offset);
    const value = key === "role" && (article || !startsSentence(before)) ? lowerFirst(raw) : raw;
    if (!article) return value;
    const fixed = indefiniteArticle(value);
    const capital = article.charAt(0) === "A";
    return `${capital ? fixed.charAt(0).toUpperCase() + fixed.slice(1) : fixed} ${value}`;
  });
}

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
