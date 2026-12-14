import { PASSWORD_MIN_LENGTH } from "@/lib/validation/auth";

/**
 * A hint about how guessable a new password is (F3). Advisory only: the
 * server enforces just the length rules (10 to 128 characters). Isomorphic.
 */

export type PasswordStrengthLevel = 0 | 1 | 2 | 3 | 4;

export interface PasswordStrength {
  level: PasswordStrengthLevel;
  /** "Too short", "Weak", "Fair", "Good", "Strong"; empty before anything is typed. */
  label: string;
  hint: string;
}

const COMMON_FRAGMENTS = [
  "password",
  "passw0rd",
  "123456",
  "654321",
  "qwerty",
  "asdfgh",
  "letmein",
  "welcome",
  "iloveyou",
  "admin",
  "forge",
  "abc123",
  "111111",
] as const;

function characterClasses(password: string): number {
  let classes = 0;
  if (/[a-z]/.test(password)) classes += 1;
  if (/[A-Z]/.test(password)) classes += 1;
  if (/\d/.test(password)) classes += 1;
  if (/[^A-Za-z0-9]/.test(password)) classes += 1;
  return classes;
}

/** Words from the person's own details ("meera", "iyer" from the name or email) that should not carry a password. */
function personalFragments(context: readonly string[]): string[] {
  return context
    .flatMap((value) => value.toLowerCase().split(/[^a-z0-9]+/))
    .filter((fragment) => fragment.length >= 4);
}

/** How strong `password` looks. `context` holds the name and email typed in the same form. */
export function passwordStrength(password: string, context: readonly string[] = []): PasswordStrength {
  if (password.length === 0) {
    return { level: 0, label: "", hint: `Use at least ${PASSWORD_MIN_LENGTH} characters. A short phrase is easy to remember.` };
  }
  if (password.length < PASSWORD_MIN_LENGTH) {
    const missing = PASSWORD_MIN_LENGTH - password.length;
    return { level: 1, label: "Too short", hint: `Add ${missing} more ${missing === 1 ? "character" : "characters"}.` };
  }
  const lower = password.toLowerCase();
  if (new Set(lower).size <= 2) {
    return { level: 1, label: "Weak", hint: "Avoid repeating the same characters." };
  }
  if (COMMON_FRAGMENTS.some((fragment) => lower.includes(fragment)) || personalFragments(context).some((fragment) => lower.includes(fragment))) {
    return { level: 1, label: "Weak", hint: "Avoid common passwords and your own name or email." };
  }
  const classes = characterClasses(password);
  if (password.length >= 20 || (password.length >= 14 && classes >= 3)) {
    return { level: 4, label: "Strong", hint: "This password is hard to guess." };
  }
  if (password.length >= 16 || (password.length >= 12 && classes >= 3)) {
    return { level: 3, label: "Good", hint: "A few more characters make it even harder to guess." };
  }
  return { level: 2, label: "Fair", hint: "Make it longer, or mix in numbers, capitals and symbols." };
}
