import { describe, expect, it } from "vitest";
import { MICHIGAN } from "../test/michiganTax";
import { directTax, NO_TAX, showTax, tradeTax, type TaxRule } from "./salesTax";

// Made up: 7.25%, on shipping too, on top at a show, and a trade-in comes off.
const OTHER: TaxRule = {
  state: "CA",
  percent: 7.25,
  shipping_taxed: true,
  shows_include_tax: false,
  trade_in_off: true,
};

describe("sales tax works out as on the server (tests/test_sales_tax.py)", () => {
  it("inside a price at a show", () => {
    expect([1000, 6000, 2000, 1, 0].map((cents) => showTax(MICHIGAN, cents).taxCents)).toEqual([57, 340, 113, 0, 0]);
    expect(showTax(MICHIGAN, 1000)).toMatchObject({ priceCents: 943, paysCents: 1000 });
  });

  it("on top of a price at a show, half a cent up", () => {
    expect(showTax(OTHER, 2000)).toEqual({ priceCents: 2000, taxCents: 145, paysCents: 2145, problem: "" });
    expect(showTax(OTHER, 200).taxCents).toBe(15); // 14.5
  });

  it("on a direct sale, with or without the shipping", () => {
    expect(directTax(MICHIGAN, 10550, 500)).toMatchObject({ taxCents: 633, paysCents: 11683 });
    expect(directTax(OTHER, 10000, 500)).toMatchObject({ taxCents: 761, taxableCents: 10500 }); // 761.25
  });

  it("in a trade, on everything or only on their cash", () => {
    expect(tradeTax(MICHIGAN, 10000, 2000).taxCents).toBe(566);
    expect(tradeTax(OTHER, 10000, 2145).taxCents).toBe(145);
    expect(tradeTax(OTHER, 10000, 0).taxCents).toBe(0);
  });

  it("stops at a question nobody has answered, and asks none without a rate", () => {
    const open = { ...OTHER, shipping_taxed: null, shows_include_tax: null, trade_in_off: null };
    for (const { problem } of [showTax(open, 100), directTax(open, 100, 50), tradeTax(open, 100, 0)])
      expect(problem).toMatch(/Check with your state or accountant/);
    expect(directTax(open, 100, 0).problem).toBe("");
    for (const taxed of [showTax(NO_TAX, 100), directTax(NO_TAX, 100, 50), tradeTax(NO_TAX, 100, 0)])
      expect(taxed).toMatchObject({ taxCents: 0, problem: "" });
  });
});
