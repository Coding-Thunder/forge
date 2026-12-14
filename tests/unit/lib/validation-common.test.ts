import { z } from "zod";
import { describe, expect, it } from "vitest";
import { isReservedUsername, isValidUsernameFormat } from "@/lib/domain/reserved-usernames";
import {
  emailSchema,
  firstSearchParam,
  httpUrlSchema,
  isObjectIdLike,
  objectIdSchema,
  optionalHttpUrlSchema,
  optionalTrimmedString,
  pageParamsSchema,
  searchParamBoolean,
  searchParamEnum,
  searchParamInt,
  searchParamList,
  searchParamObjectId,
  searchParamText,
  trimmedString,
  usernameSchema,
  zodFieldErrors,
} from "@/lib/validation/common";

const ID = "64b7f0c2a1b2c3d4e5f60718";

describe("objectIdSchema", () => {
  it("accepts 24 hex characters and normalises case", () => {
    expect(objectIdSchema.parse(` ${ID.toUpperCase()} `)).toBe(ID);
    expect(isObjectIdLike(ID)).toBe(true);
  });

  it.each(["", "123", `${ID}0`, "zzzzzzzzzzzzzzzzzzzzzzzz"])("rejects %j", (value) => {
    expect(objectIdSchema.safeParse(value).success).toBe(false);
    expect(isObjectIdLike(value)).toBe(false);
  });
});

describe("pageParamsSchema", () => {
  it("parses strings and falls back on bad values", () => {
    expect(pageParamsSchema.parse({ page: "3", pageSize: "10" })).toEqual({ page: 3, pageSize: 10 });
    expect(pageParamsSchema.parse({})).toEqual({ page: 1, pageSize: 20 });
    expect(pageParamsSchema.parse({ page: "-2", pageSize: "abc" })).toEqual({ page: 1, pageSize: 20 });
    expect(pageParamsSchema.parse({ page: "1.5", pageSize: "0" })).toEqual({ page: 1, pageSize: 20 });
  });

  it("caps the page size", () => {
    expect(pageParamsSchema.parse({ page: "1", pageSize: "500" })).toEqual({ page: 1, pageSize: 50 });
  });
});

describe("text helpers", () => {
  it("trimmedString enforces trimmed length", () => {
    const schema = trimmedString(3, 10);
    expect(schema.parse("  abc  ")).toBe("abc");
    expect(schema.safeParse("  ab ").error?.issues[0]?.message).toBe("Enter at least 3 characters.");
    expect(schema.safeParse("abcdefghijk").error?.issues[0]?.message).toBe("Use at most 10 characters.");
    expect(trimmedString(1, 5).safeParse("   ").error?.issues[0]?.message).toBe("This field is required.");
  });

  it("optionalTrimmedString turns empty input into null", () => {
    const schema = optionalTrimmedString(5);
    expect(schema.parse("  ")).toBeNull();
    expect(schema.parse(undefined)).toBeNull();
    expect(schema.parse(null)).toBeNull();
    expect(schema.parse(" hi ")).toBe("hi");
    expect(schema.safeParse("toolong").success).toBe(false);
  });
});

describe("URLs and email", () => {
  it("httpUrlSchema accepts absolute http(s) links only", () => {
    expect(httpUrlSchema.parse(" https://forge.example.com/jobs ")).toBe("https://forge.example.com/jobs");
    expect(httpUrlSchema.safeParse("javascript:alert(1)").success).toBe(false);
    expect(httpUrlSchema.safeParse("ftp://example.com").success).toBe(false);
    expect(httpUrlSchema.safeParse("example.com").success).toBe(false);
    expect(httpUrlSchema.safeParse(`https://example.com/${"a".repeat(2050)}`).success).toBe(false);
  });

  it("optionalHttpUrlSchema allows an empty value", () => {
    expect(optionalHttpUrlSchema.parse("")).toBeNull();
    expect(optionalHttpUrlSchema.parse(undefined)).toBeNull();
    expect(optionalHttpUrlSchema.parse("https://github.com/forge")).toBe("https://github.com/forge");
    expect(optionalHttpUrlSchema.safeParse("not a url").success).toBe(false);
  });

  it("emailSchema trims and lowercases", () => {
    expect(emailSchema.parse("  Asha.Rao@Example.COM ")).toBe("asha.rao@example.com");
    expect(emailSchema.safeParse("asha@").success).toBe(false);
  });
});

describe("usernameSchema", () => {
  it.each([
    ["Asha_Rao", "asha_rao"],
    ["dev-42", "dev-42"],
    ["abc", "abc"],
  ])("accepts %j as %j", (input, output) => {
    expect(usernameSchema.parse(input)).toBe(output);
  });

  it.each([
    ["ab", "Use at least 3 characters."],
    ["a".repeat(31), "Use at most 30 characters."],
    ["-dev", "Use letters, numbers"],
    ["dev_", "Use letters, numbers"],
    ["dev.ops", "Use letters, numbers"],
    ["admin", "reserved"],
    ["jobs", "reserved"],
    ["forge-team", "reserved"],
  ])("rejects %j", (input, message) => {
    const result = usernameSchema.safeParse(input);
    expect(result.success).toBe(false);
    expect(result.error?.issues.map((issue) => issue.message).join(" ")).toContain(message);
  });

  it("shares its rules with the reserved-username helpers", () => {
    expect(isReservedUsername("Support")).toBe(true);
    expect(isReservedUsername("support-desk")).toBe(true);
    expect(isReservedUsername("asha")).toBe(false);
    expect(isValidUsernameFormat("asha")).toBe(true);
    expect(isValidUsernameFormat("a")).toBe(false);
  });
});

describe("zodFieldErrors", () => {
  it("keys messages by dotted path, first message per field", () => {
    const schema = z.object({
      pricing: z.object({ monthly: z.number().min(100, "Too low.").max(200, "Too high.") }),
      name: z.string().min(2, "Name is too short."),
    });
    const result = schema.safeParse({ pricing: { monthly: 5 }, name: "a" });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(zodFieldErrors(result.error)).toEqual({ "pricing.monthly": ["Too low."], name: ["Name is too short."] });
    }
  });

  it("puts errors without a path under root", () => {
    const result = z.string().safeParse(5);
    expect(result.success).toBe(false);
    if (!result.success) expect(Object.keys(zodFieldErrors(result.error))).toEqual(["root"]);
  });
});

describe("search param helpers", () => {
  it("reads the first value", () => {
    expect(firstSearchParam(["a", "b"])).toBe("a");
    expect(firstSearchParam("x")).toBe("x");
    expect(firstSearchParam(undefined)).toBeUndefined();
  });

  it("searchParamText trims, caps and drops empty values", () => {
    expect(searchParamText("  react  ")).toBe("react");
    expect(searchParamText("   ")).toBeUndefined();
    expect(searchParamText("abcdef", 3)).toBe("abc");
  });

  it("searchParamList splits, trims and de-duplicates", () => {
    expect(searchParamList(["react,node", " react ", "", "figma"])).toEqual(["react", "node", "figma"]);
    expect(searchParamList(undefined)).toEqual([]);
    expect(searchParamList("a,b,c", 2)).toEqual(["a", "b"]);
  });

  it("searchParamInt accepts integers within bounds only", () => {
    expect(searchParamInt("42")).toBe(42);
    expect(searchParamInt("-3")).toBe(-3);
    expect(searchParamInt("4.5")).toBeUndefined();
    expect(searchParamInt("1e3")).toBeUndefined();
    expect(searchParamInt("99999999999999999999")).toBeUndefined();
    expect(searchParamInt("5", { min: 10 })).toBeUndefined();
    expect(searchParamInt("50", { max: 10 })).toBeUndefined();
  });

  it("searchParamEnum matches allowed values exactly", () => {
    const allowed = ["FIXED", "HOURLY"] as const;
    expect(searchParamEnum("HOURLY", allowed)).toBe("HOURLY");
    expect(searchParamEnum("hourly", allowed)).toBeUndefined();
  });

  it("searchParamBoolean understands common spellings", () => {
    expect(searchParamBoolean("true")).toBe(true);
    expect(searchParamBoolean("1")).toBe(true);
    expect(searchParamBoolean("off")).toBe(false);
    expect(searchParamBoolean("maybe")).toBeUndefined();
  });

  it("searchParamObjectId validates and lowercases", () => {
    expect(searchParamObjectId(ID.toUpperCase())).toBe(ID);
    expect(searchParamObjectId("nope")).toBeUndefined();
  });
});
