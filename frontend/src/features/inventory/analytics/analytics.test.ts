import { describe, expect, it } from "vitest";
import { addDays, todayLocal } from "../../performance/dateRange";
import type { Sale } from "../../performance/performanceApi";
import type { CardRow } from "../cards/cardsApi";
import {
  askingPrices,
  averageAge,
  biggestUnlisted,
  daysOfStock,
  filledIn,
  inStock,
  moneyBy,
  moneyByAge,
  olderThan90,
  priceBands,
} from "./analyticsLogic";

const card = (id: number, changes: Partial<CardRow> = {}): CardRow => ({
  id,
  serial: `CL-00000${id}`,
  description: `TEST card ${id}`,
  status: "hold",
  cost_cents: 100,
  group_count: 1,
  lot: "TEST A",
  purchase_date: addDays(todayLocal(), -10),
  listed_price_cents: null,
  listed_date: null,
  sport: "",
  assigned_to: "",
  location: "",
  times_shown: 0,
  ...changes,
});
const sale = (cost_cents: number, profit_cents: number, days_to_sell: number | null) =>
  ({ cost_cents, profit_cents, days_to_sell }) as Sale;

describe("inventory analytics", () => {
  it("leaves sold and lost cards out of the stock, and compares only priced listings with their cost", () => {
    const stock = inStock([
      card(1, { status: "listed", listed_price_cents: 900, cost_cents: 300 }),
      card(2, { status: "listed", cost_cents: 5000 }),
      card(3, { status: "sold" }),
      card(4, { status: "lost" }),
      card(5, { status: "at_grader" }),
    ]);
    expect(stock.map(({ id }) => id)).toEqual([1, 2, 5]);
    expect(askingPrices(stock)).toEqual({ listed: 2, unpriced: 1, askingCents: 900, costCents: 300 });
  });

  it("counts a bulk group as its cards, and puts it in the band of what each one cost", () => {
    const [cheap, middle] = priceBands([card(1, { cost_cents: 2000, group_count: 40 })], [sale(100, 50, 20)]);
    expect(cheap).toEqual({
      label: "Under $5",
      cards: 40,
      costCents: 2000,
      sold: 1,
      soldPercent: 2,
      daysToSell: 20,
      profitPerCardCents: 50,
    });
    expect([middle.sold, middle.soldPercent, middle.profitPerCardCents]).toEqual([0, null, null]);
  });

  it("splits cost by age, with the cards that have no purchase date on their own", () => {
    const stock = [
      card(1),
      card(2, { purchase_date: addDays(todayLocal(), -120), cost_cents: 700 }),
      card(3, { purchase_date: null }),
    ];
    expect(moneyByAge(stock).map((row) => [row.label, row.costCents])).toEqual([
      ["0–30 days", 100],
      ["31–90 days", 0],
      ["91–180 days", 700],
      ["Over 180 days", 0],
      ["No purchase date", 100],
    ]);
    expect(olderThan90(stock)).toMatchObject({ cards: 1, costCents: 700 });
    expect(averageAge(stock)).toBe(65);
    expect(averageAge([stock[2]])).toBeNull();
  });

  it("shows the biggest lots and adds up the rest", () => {
    const stock = Array.from({ length: 10 }, (_, index) =>
      card(index, { lot: `TEST ${index}`, cost_cents: index + 1 }),
    );
    const rows = moneyBy(stock, "lot");
    expect(rows).toHaveLength(8);
    expect(rows[0]).toMatchObject({ label: "TEST 9", costCents: 10 });
    expect(rows[7]).toEqual({ label: "3 others", cards: 3, costCents: 6 });
    expect(moneyBy([card(1)], "sport")[0].label).toBe("No sport filled in");
  });

  it("has no pace without sales, and lists only Hold cards as not for sale", () => {
    expect(daysOfStock([card(1)], [])).toBeNull();
    expect(daysOfStock([card(1), card(2)], [sale(1, 1, 1)])).toBe(180);
    const held = biggestUnlisted([card(1), card(2, { cost_cents: 900 }), card(3, { status: "listed" })]);
    expect(held.map(({ id }) => id)).toEqual([2, 1]);
  });

  it("measures the listed price only on listed cards", () => {
    const rows = filledIn([card(1), card(2, { status: "listed", listed_price_cents: 500 })]);
    expect(rows.map(({ label, filled, of }) => [label, filled, of])).toEqual([
      ["Sport", 0, 2],
      ["Lot", 2, 2],
      ["Purchase date", 2, 2],
      ["Assigned to", 0, 2],
      ["Listed price", 1, 1],
    ]);
  });
});
