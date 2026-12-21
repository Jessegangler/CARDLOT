import { describe, expect, it } from "vitest";
import { alreadySold, michiganTaxCents, showTotals, type OpenShow } from "./showModeLogic";

const show: OpenShow = {
  name: "Novi card show",
  date: "2026-12-27",
  startCashCents: 50000,
  sales: [
    { cardId: 7, serial: "CL-000412", description: "Skenes", priceCents: 2000, taxCents: 120, payment: "show_cash" },
    { cardId: 8, serial: "CL-000201", description: "Judge", priceCents: 4500, taxCents: 270, payment: "venmo" },
  ],
  buys: [{ description: "Wemby Prizm", priceCents: 3000, entryId: 91 }],
};

describe("show mode", () => {
  it("works out Michigan tax like the server (6%, half up)", () => {
    expect(michiganTaxCents(2000)).toBe(120);
    expect(michiganTaxCents(1025)).toBe(62);
    expect(michiganTaxCents(1008)).toBe(60);
  });

  it("expects start cash plus cash sales with tax, minus cash buys", () => {
    const totals = showTotals(show);
    expect(totals.salesCents).toBe(6500);
    expect(totals.cashFromSalesCents).toBe(2120);
    expect(totals.expectedCashCents).toBe(50000 + 2120 - 3000);
  });

  it("knows a card already sold at this show", () => {
    expect(alreadySold(show, 7)).toBe(true);
    expect(alreadySold(show, 9)).toBe(false);
  });
});
