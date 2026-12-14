import { describe, expect, it } from "vitest";
import {
  actionNameIn,
  exemptLiterals,
  exportedMethods,
  findCalls,
  membershipOptionsIn,
  stripComments,
  topLevelObjects,
} from "./source-scan";

/**
 * The scanners behind the Payment Shield's static checks must not be fooled
 * by quote styles, comments, variables, spreads or code inside handlers.
 */

const GUARDS = ["requireViewer", "requireRole", "requirePermission", "requireActor", "requireApiViewer"] as const;

describe("stripComments", () => {
  it("removes line and block comments but keeps strings that look like comments", () => {
    const source = [
      'const url = "https://forge.example/path"; // membership: "exempt"',
      "/* membership: 'exempt' */ const note = '/* not a comment */';",
      "const tpl = `// still a string`;",
    ].join("\n");
    const code = stripComments(source);
    expect(code).toContain('"https://forge.example/path"');
    expect(code).toContain("'/* not a comment */'");
    expect(code).toContain("`// still a string`");
    expect(code).not.toContain("exempt");
    expect(code.split("\n")).toHaveLength(3);
  });
});

describe("exemptLiterals", () => {
  it("finds every quote style and tells option values from loose literals", () => {
    const source = [
      'await requireActor({ membership: "exempt" });',
      "await requireActor({ membership: 'exempt' });",
      "await requireActor({ membership:`exempt` });",
      'const sneaky = "exempt";',
      '// membership: "exempt" in a comment',
    ].join("\n");
    expect(exemptLiterals(source).map((literal) => literal.asMembershipOption)).toEqual([true, true, true, false]);
  });
});

describe("findCalls and membershipOptionsIn", () => {
  it("reads literal options in any quote style", () => {
    const source = `
      await requireRole([...AREA_ROLES.client], { membership: 'exempt' });
      await requireViewer({ allowIncompleteOnboarding: true, membership: "exempt" });
      await requireActor({ roles: ["CLIENT"] });
      await requireApiViewer({ membership: "required" });
    `;
    const calls = findCalls(source, GUARDS);
    expect(calls.map((call) => call.callee)).toEqual(["requireRole", "requireViewer", "requireActor", "requireApiViewer"]);
    expect(calls.map((call) => membershipOptionsIn(call.args))).toEqual([["exempt"], ["exempt"], [], ["required"]]);
  });

  it("flags values the policy cannot check: variables, ternaries, shorthand and spreads", () => {
    const source = `
      const opts = { membership: "exempt" } as const;
      await requireActor({ membership: requirement });
      await requireActor({ membership: isOnboarding ? "exempt" : "required" });
      await requireActor({ membership });
      await requireApiViewer({ ...opts });
      await requireViewer(opts);
    `;
    const calls = findCalls(source, GUARDS);
    expect(calls.slice(0, 4).map((call) => membershipOptionsIn(call.args))).toEqual([["dynamic"], ["dynamic"], ["dynamic"], ["dynamic"]]);
    // A bare identifier argument has no options of its own: the caller must be checked by the literal scan.
    expect(membershipOptionsIn(calls[4]?.args ?? "")).toEqual([]);
  });

  it("ignores spreads and membership fields inside nested code such as a handler", () => {
    const source = `
      export const saveAction = createAction({
        name: "profile.update",
        schema,
        membership: "exempt",
        handler: async (input, { actor }) => save(actor, { ...input, membership: actor.membership, name: "nested" }),
      });
    `;
    const [call] = findCalls(source, ["createAction"]);
    expect(membershipOptionsIn(call?.args ?? "")).toEqual(["exempt"]);
    expect(actionNameIn(call?.args ?? "")).toBe("profile.update");
    expect(topLevelObjects(call?.args ?? "")).not.toContain("nested");
  });

  it("finds calls with type arguments and across lines", () => {
    const source = `const action = createPublicAction<typeof schema, Result>(\n  {\n    name: 'contact.send',\n  },\n);`;
    const [call] = findCalls(source, ["createPublicAction"]);
    expect(actionNameIn(call?.args ?? "")).toBe("contact.send");
  });

  it("does not take a comment for an action name", () => {
    const source = `createAction({ /* name: "auth.fake", */ name: "jobs.create", schema, handler })`;
    const [call] = findCalls(source, ["createAction"]);
    expect(actionNameIn(call?.args ?? "")).toBe("jobs.create");
  });
});

describe("exportedMethods", () => {
  it("lists function, const and re-exported handlers", () => {
    const source = `
      export async function GET() {}
      export const POST = handler;
      export { remove as DELETE, helper };
      // export function PUT() {}
    `;
    expect(exportedMethods(source).sort()).toEqual(["DELETE", "GET", "POST"]);
  });
});
