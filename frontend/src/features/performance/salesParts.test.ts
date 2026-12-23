import { describe, expect, it } from "vitest";
import type { Sale } from "./performanceApi";
import { partHeights, partsWords, salesParts } from "./salesParts";

const sale = (price: number, net: number, cost: number, more: Partial<Sale> = {}) =>
  ({ price_cents: price, net_cents: net, cost_cents: cost, profit_cents: net - cost, ...more }) as Sale;

function adds(sales: Sale[]) {
  const parts = salesParts(sales);
  expect(parts.costCents + parts.feesCents + parts.unknownCents + parts.profitCents).toBe(parts.salesCents);
  return parts;
}

describe("what a bar of sales is made of (#326)", () => {
  it("splits a normal week into cost, fees and profit, to the cent", () => {
    const parts = adds([sale(30001, 27000, 18000), sale(20000, 18501, 10000)]);
    expect(partsWords(parts)).toBe("Sales $500 · cards cost $280 · fees $45 · profit $175");
    expect(partHeights(parts).map((part) => part.name)).toEqual(["cost", "fees", "profit"]);
  });

  it("never draws a loss higher than the sales, and says it in words", () => {
    const parts = adds([sale(10000, 9000, 13000)]);
    expect(partHeights(parts)).toEqual([{ name: "cost", percent: 100 }]);
    expect(partsWords(parts)).toContain("lost $40");
  });

  it("doesn't show a card with no known cost as profit; a consigned one is all profit", () => {
    const parts = adds([sale(5000, 4500, 0, { cost_known: false }), sale(1000, 1000, 0, { cost_known: true })]);
    expect([parts.unknownCents, parts.profitCents, parts.unknownCards]).toEqual([4500, 1000, 1]);
    expect(partsWords(parts)).toContain("Cost not known for 1 card");
  });
});
