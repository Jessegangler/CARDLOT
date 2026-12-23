import { describe, expect, it } from "vitest";
import { sentence, whyItMoved, worthKnowing } from "./explainLogic";
import type { Sale } from "./performanceApi";

const sale = (id: number, price: number, net: number, cost: number, more: Partial<Sale> = {}) =>
  ({
    card_id: id,
    description: `TEST card ${id}`,
    lot: "",
    channel: "ebay",
    price_cents: price,
    net_cents: net,
    cost_cents: cost,
    profit_cents: net - cost,
    fees_known: true,
    days_to_sell: 30,
    ...more,
  }) as Sale;

describe("a group of sales in words (#327)", () => {
  it("says what sold, what it cost and what was left", () => {
    expect(sentence([sale(1, 30000, 27000, 18000), sale(2, 20000, 18500, 10000)])).toBe(
      "2 cards sold for $500. They cost $280, fees and shipping were $45, and $175 was left: " +
        "63 cents on every dollar the cards cost.",
    );
  });

  it("says a loss, an unknown cost and a single sale plainly", () => {
    expect(sentence([sale(1, 10000, 10000, 14000)])).toBe("1 card sold for $100. It cost $140, and $40 was lost.");
    expect(sentence([sale(1, 5000, 4500, 0, { cost_known: false })])).toBe(
      "1 card sold for $50. Cost not known for 1 card, so this isn't the whole profit.",
    );
    expect(worthKnowing([sale(1, 10000, 10000, 5000)], [])).toEqual([]);
  });

  it("names a loss and a fast group, and never calls two sales usual", () => {
    const quick = [1, 2, 3].map((id) => sale(id, 2000, 2000, id === 3 ? 2500 : 1000, { days_to_sell: 2 }));
    const usual = [...quick, ...[4, 5, 6, 7].map((id) => sale(id, 2000, 2000, 1000, { days_to_sell: 60 }))];
    const lines = worthKnowing(quick, usual).join(" ");
    expect(lines).toContain("Biggest loss: TEST card 3, $5.");
    expect(lines).toContain("much faster than usual");
    expect(worthKnowing(quick.slice(0, 2), usual).join(" ")).not.toContain("usual");
  });

  it("says why a figure moved", () => {
    const before = [sale(1, 10000, 9000, 5000), sale(2, 10000, 10000, 5000, { channel: "whatnot" })];
    const now = [sale(3, 20000, 16000, 5000), sale(4, 10000, 10000, 5000, { channel: "whatnot" })];
    expect(whyItMoved("fees", now, before)[0]).toBe("Fees went up $30, mostly from eBay.");
    expect(whyItMoved("cards", now, before)).toEqual([]);
  });
});
