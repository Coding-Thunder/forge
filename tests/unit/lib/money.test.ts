import { describe, expect, it } from "vitest";
import {
  formatMoney,
  fromMinor,
  MAX_AMOUNT_MINOR,
  MAX_AMOUNT_RUPEES,
  moneyMinorSchema,
  moneyRupees,
  moneyRupeesSchema,
  toMinor,
} from "@/lib/money";

describe("toMinor / fromMinor", () => {
  it.each([
    [0, 0],
    [1, 100],
    [19.99, 1999],
    [0.1 + 0.2, 30],
    [1.005, 101],
    [1.015, 102],
    [1250.5, 125050],
    [-1.005, -101],
    [-0, 0],
    [1e-7, 0],
    [MAX_AMOUNT_RUPEES, MAX_AMOUNT_MINOR],
  ])("toMinor(%s) = %s", (rupees, minor) => {
    expect(toMinor(rupees)).toBe(minor);
  });

  it("never returns negative zero", () => {
    expect(Object.is(toMinor(-0.001), 0)).toBe(true);
  });

  it("rejects non-finite amounts", () => {
    expect(() => toMinor(Number.NaN)).toThrow(RangeError);
    expect(() => toMinor(Number.POSITIVE_INFINITY)).toThrow(RangeError);
    expect(() => fromMinor(Number.NaN)).toThrow(RangeError);
  });

  it("converts paise back to rupees", () => {
    expect(fromMinor(1999)).toBe(19.99);
    expect(fromMinor(9900)).toBe(99);
    expect(fromMinor(toMinor(1234.56))).toBe(1234.56);
  });
});

describe("formatMoney", () => {
  it.each([
    [0, "₹0"],
    [9900, "₹99"],
    [125050, "₹1,250.50"],
    [10, "₹0.10"],
    [1_00_000_00, "₹1,00,000"],
    [12_34_567_89, "₹12,34,567.89"],
    [-9900, "-₹99"],
  ])("formatMoney(%s) = %s", (minor, text) => {
    expect(formatMoney(minor)).toBe(text);
  });

  it.each([
    [99_900, "₹999"],
    [4_500_000, "₹45K"],
    [4_550_000, "₹45.5K"],
    [9_999_900, "₹1L"],
    [12_000_000, "₹1.2L"],
    [3_50_00_000_00, "₹3.5Cr"],
    [-12_000_000, "-₹1.2L"],
  ])("compact formatMoney(%s) = %s", (minor, text) => {
    expect(formatMoney(minor, { compact: true })).toBe(text);
  });

  it("rejects non-finite amounts", () => {
    expect(() => formatMoney(Number.NaN)).toThrow(RangeError);
  });
});

describe("moneyRupees schema", () => {
  it.each([
    ["1250", 125000],
    ["1,250.50", 125050],
    ["₹ 99", 9900],
    [" 0.5 ", 50],
    [1250.5, 125050],
    [0, 0],
  ])("parses %j to %s paise", (input, minor) => {
    expect(moneyRupeesSchema.parse(input)).toBe(minor);
  });

  it.each([["", "Enter an amount."], ["12.345", "at most two decimal places"], ["-5", "at most two decimal places"], ["abc", "at most two decimal places"]])(
    "rejects %j",
    (input, message) => {
      const result = moneyRupeesSchema.safeParse(input);
      expect(result.success).toBe(false);
      expect(result.error?.issues[0]?.message).toContain(message);
    },
  );

  it("enforces min and max in rupees", () => {
    const schema = moneyRupees({ min: 100, max: 50_000 });
    expect(schema.parse("100")).toBe(10_000);
    expect(schema.safeParse("99.99").error?.issues[0]?.message).toBe("Enter at least ₹100.");
    expect(schema.safeParse("50000.01").error?.issues[0]?.message).toBe("Enter at most ₹50,000.");
  });

  it("rejects amounts above one crore by default", () => {
    expect(moneyRupeesSchema.safeParse(String(MAX_AMOUNT_RUPEES + 1)).success).toBe(false);
    expect(moneyRupeesSchema.parse(String(MAX_AMOUNT_RUPEES))).toBe(MAX_AMOUNT_MINOR);
  });
});

describe("moneyMinorSchema", () => {
  it("accepts whole, non-negative paise within the limit", () => {
    expect(moneyMinorSchema.parse(9900)).toBe(9900);
    expect(moneyMinorSchema.safeParse(99.5).success).toBe(false);
    expect(moneyMinorSchema.safeParse(-1).success).toBe(false);
    expect(moneyMinorSchema.safeParse(MAX_AMOUNT_MINOR + 1).success).toBe(false);
  });
});
