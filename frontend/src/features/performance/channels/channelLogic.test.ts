import { describe, expect, it } from "vitest";
import { breakdownRow } from "../breakdownLogic";
import type { Sale } from "../performanceApi";
import { channelInsight, hundredDollars, salesOn, sideBySide } from "./channelLogic";

const sold = (count: number, channel: string, price: number, net: number, fees_known = true): Sale[] =>
  Array.from({ length: count }, (_, index) => ({
    ...{ card_id: index, serial: "", description: "TEST card", sport: "", lot: "", channel, fees_known },
    ...{ sold_date: "2026-12-01", price_cents: price, net_cents: net, cost_cents: 500, days_to_sell: 10 },
    profit_cents: net - 500,
  }));
const CHANNELS = ["eBay", "In person"];
const bestAt = (sales: Sale[], label: string) =>
  sideBySide(sales, CHANNELS)
    .find((measure) => measure.label === label)
    ?.channels.find((one) => one.best)?.channel;
const insight = (sales: Sale[]) =>
  channelInsight(
    CHANNELS.map((channel) => breakdownRow(channel, salesOn(sales, channel))),
    sales,
  );

describe("comparing channels", () => {
  const ebay = sold(10, "ebay", 2000, 1500);

  it("names the best when the fees are known", () => {
    const sales = [...ebay, ...sold(6, "in_person", 2000, 2000)];
    expect(bestAt(sales, "Profit per card")).toBe("In person");
    expect(bestAt(sales, "Fees and shipping")).toBe("In person");
    expect(insight(sales)).toContain("In person earned the most on each one: $15.00");
  });

  it("names nobody the best at fees or profit while a channel's fees are missing", () => {
    const sales = [...ebay, ...sold(5, "in_person", 2000, 2000, false), ...sold(1, "in_person", 2000, 2000)];
    for (const label of ["Net profit", "Profit per card", "Profit margin", "Fees and shipping"]) {
      expect(bestAt(sales, label)).toBeUndefined();
    }
    expect(bestAt(sales, "Cards sold")).toBe("eBay");
    expect(insight(sales)).toBe("");
  });

  it("splits $100 into parts that add up, also at a loss", () => {
    expect(hundredDollars(breakdownRow("eBay", ebay))).toEqual({ cost: 25, fees: 25, profit: 50 });
    expect(hundredDollars(breakdownRow("eBay", sold(1, "ebay", 1000, 300)))).toEqual({
      cost: 50,
      fees: 70,
      profit: -20,
    });
  });
});
