/**
 * Small, dependency-free source scanners for the Payment Shield's static
 * checks (tests/unit/access/policy.test.ts). They work on TypeScript source
 * text: comments are removed first (string and template literals are kept),
 * so documentation that mentions `membership: "exempt"` never counts.
 */

/** The source without comments; strings, template literals and line breaks are kept. */
export function stripComments(source: string): string {
  let out = "";
  let i = 0;
  let quote: string | null = null;
  while (i < source.length) {
    const char = source[i] ?? "";
    const next = source[i + 1] ?? "";
    if (quote) {
      out += char;
      if (char === "\\") {
        out += next;
        i += 2;
        continue;
      }
      if (char === quote) quote = null;
      i += 1;
      continue;
    }
    if (char === '"' || char === "'" || char === "`") {
      quote = char;
      out += char;
      i += 1;
      continue;
    }
    if (char === "/" && next === "/") {
      while (i < source.length && source[i] !== "\n") i += 1;
      continue;
    }
    if (char === "/" && next === "*") {
      const end = source.indexOf("*/", i + 2);
      const stop = end === -1 ? source.length : end + 2;
      out += source.slice(i, stop).replace(/[^\n]/g, "");
      i = stop;
      continue;
    }
    out += char;
    i += 1;
  }
  return out;
}

export interface CallSite {
  /** The called name, e.g. "requireActor". */
  callee: string;
  /** Source text between the call's parentheses. */
  args: string;
  /** Offset of the callee in the (comment-free) source. */
  index: number;
}

/** Calls of `names` with their argument text (balanced parentheses; strings respected). */
export function findCalls(source: string, names: readonly string[]): CallSite[] {
  const code = stripComments(source);
  const pattern = new RegExp(`\\b(${names.map((name) => name.replace(/[$]/g, "\\$")).join("|")})\\s*(?:<[^>()]*>)?\\s*\\(`, "g");
  const calls: CallSite[] = [];
  for (const match of code.matchAll(pattern)) {
    const open = (match.index ?? 0) + match[0].length - 1;
    let depth = 0;
    let quote: string | null = null;
    let end = -1;
    for (let i = open; i < code.length; i += 1) {
      const char = code[i];
      if (quote) {
        if (char === "\\") i += 1;
        else if (char === quote) quote = null;
        continue;
      }
      if (char === '"' || char === "'" || char === "`") quote = char;
      else if (char === "(") depth += 1;
      else if (char === ")") {
        depth -= 1;
        if (depth === 0) {
          end = i;
          break;
        }
      }
    }
    calls.push({ callee: match[1] ?? "", args: code.slice(open + 1, end === -1 ? code.length : end), index: match.index ?? 0 });
  }
  return calls;
}

const EXEMPT_LITERAL = /(["'`])exempt\1/g;
const MEMBERSHIP_OPTION = /\bmembership\s*:\s*$/;

/** Every "exempt" string literal (any quote style) in the source, comments excluded. */
export function exemptLiterals(source: string): { index: number; asMembershipOption: boolean }[] {
  const code = stripComments(source);
  return [...code.matchAll(EXEMPT_LITERAL)].map((match) => {
    const before = code.slice(Math.max(0, (match.index ?? 0) - 40), match.index ?? 0);
    return { index: match.index ?? 0, asMembershipOption: MEMBERSHIP_OPTION.test(before) };
  });
}

/**
 * The own text of the object literals passed directly as arguments: nested
 * brackets (a handler's body, an array of roles) are replaced by "§", so
 * only the options' own properties remain.
 */
export function topLevelObjects(args: string): string {
  const stack: string[] = [];
  let out = "";
  let quote: string | null = null;
  const inOptions = () => stack.length === 1 && stack[0] === "{";
  for (let i = 0; i < args.length; i += 1) {
    const char = args[i] ?? "";
    if (quote) {
      if (inOptions()) out += char;
      if (char === "\\") {
        if (inOptions()) out += args[i + 1] ?? "";
        i += 1;
      } else if (char === quote) quote = null;
      continue;
    }
    if (char === '"' || char === "'" || char === "`") {
      quote = char;
      if (inOptions()) out += char;
    } else if (char === "{" || char === "[" || char === "(") {
      if (inOptions()) out += "§";
      stack.push(char);
      if (inOptions()) out += " ";
    } else if (char === "}" || char === "]" || char === ")") {
      if (inOptions()) out += " ";
      stack.pop();
    } else if (inOptions()) {
      out += char;
    }
  }
  return out;
}

/**
 * The `membership` option values written directly in a call's options
 * object: "exempt" / "required" for string literals, "dynamic" for anything
 * else (a variable, a call, a ternary, a shorthand property or an object
 * spread), which the policy cannot check.
 */
export function membershipOptionsIn(args: string): ("exempt" | "required" | "dynamic")[] {
  const own = topLevelObjects(args);
  const values: ("exempt" | "required" | "dynamic")[] = [];
  for (const match of own.matchAll(/\bmembership\s*:\s*([^,\n]+)/g)) {
    const value = (match[1] ?? "").trim();
    if (/^(["'`])exempt\1$/.test(value)) values.push("exempt");
    else if (/^(["'`])required\1$/.test(value)) values.push("required");
    else values.push("dynamic");
  }
  if (/(^|[\s,])membership\s*(,|$)/.test(own.trim()) || /\.\.\./.test(own)) values.push("dynamic");
  return values;
}

/** The `name: "..."` of an action config (its own property, not one inside the handler); null when not a string literal. */
export function actionNameIn(args: string): string | null {
  return /\bname\s*:\s*(["'`])([^"'`]+)\1/.exec(topLevelObjects(args))?.[2] ?? null;
}

/** Exported HTTP method handlers of a route.ts source. */
export function exportedMethods(source: string): string[] {
  const code = stripComments(source);
  const methods = new Set<string>();
  for (const match of code.matchAll(/export\s+(?:async\s+)?function\s+(GET|HEAD|POST|PUT|PATCH|DELETE|OPTIONS)\b/g)) {
    methods.add(match[1] ?? "");
  }
  for (const match of code.matchAll(/export\s+const\s+(GET|HEAD|POST|PUT|PATCH|DELETE|OPTIONS)\b/g)) methods.add(match[1] ?? "");
  for (const match of code.matchAll(/export\s*\{([^}]*)\}/g)) {
    for (const part of (match[1] ?? "").split(",")) {
      const exported = part.split(/\s+as\s+/).pop()?.trim() ?? "";
      if (/^(GET|HEAD|POST|PUT|PATCH|DELETE|OPTIONS)$/.test(exported)) methods.add(exported);
    }
  }
  return [...methods];
}
