import { describe, expect, it } from "vitest";
import { money, parseMoney, shortDate } from "./format";

describe("bookkeeping format", () => {
  it("shows cents as dollars", () => {
    expect(money(123456)).toBe("$1,234.56");
    expect(money(-500)).toBe("-$5.00");
    expect(money(null)).toBe("");
  });

  it("reads typed amounts as cents, or null", () => {
    expect(parseMoney("12.5")).toBe(1250);
    expect(parseMoney("$1,234")).toBe(123400);
    expect(parseMoney("-2.05")).toBe(-205);
    expect(parseMoney("12.345")).toBeNull();
    expect(parseMoney("abc")).toBeNull();
  });

  it("shows ISO dates the US way", () => {
    expect(shortDate("2026-12-21")).toBe("Dec 21, 2026");
  });
});
