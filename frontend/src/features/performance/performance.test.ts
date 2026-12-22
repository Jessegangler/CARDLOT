import { describe, expect, it } from "vitest";
import type { InventorySummary } from "../inventory/dashboard/summaryApi";
import { buckets, datesLabel, daysIn, presets, quarters, rangeBefore } from "./dateRange";
import type { Sale } from "./performanceApi";
import { incomplete, missingFigure, missingSplit } from "./missingData";
import {
  applyFilters,
  attentionItems,
  change,
  expenseAccounts,
  insight,
  metricOf,
  money,
  show,
  slices,
} from "./salesLogic";

const TODAY = "2026-12-21";
const preset = (label: string) => presets(TODAY).find((range) => range.label === label)!;

function sale(changes: Partial<Sale>): Sale {
  const base = {
    card_id: 1,
    serial: "CL-000001",
    description: "TEST card",
    sport: "",
    lot: "TEST lot",
    channel: "ebay",
    sold_date: "2026-12-01",
    price_cents: 1000,
    net_cents: 800,
    fees_known: true,
    cost_cents: 300,
    days_to_sell: 10,
    ...changes,
  };
  return { ...base, profit_cents: base.net_cents - base.cost_cents };
}

describe("date ranges", () => {
  it("works out the presets, across year ends too", () => {
    expect(preset("Last 90 days")).toMatchObject({ from: "2026-09-23", to: TODAY });
    expect(preset("Last month")).toMatchObject({ from: "2026-11-01", to: "2026-11-30" });
    expect(preset("This quarter")).toMatchObject({ from: "2026-10-01", to: TODAY });
    expect(preset("Last 12 months")).toMatchObject({ from: "2026-01-01", to: TODAY });
    expect(presets("2027-01-15").find((range) => range.label === "Last month")).toMatchObject({
      from: "2026-12-01",
      to: "2026-12-31",
    });
  });

  it("gives whole quarters and marks the ones still to come", () => {
    expect(quarters(2026, "2026-08-01").map((quarter) => [quarter.from, quarter.to, quarter.started])).toEqual([
      ["2026-01-01", "2026-03-31", true],
      ["2026-04-01", "2026-06-30", true],
      ["2026-07-01", "2026-09-30", true],
      ["2026-10-01", "2026-12-31", false],
    ]);
  });

  it("compares with the same number of days before; all time has none", () => {
    const before = rangeBefore(preset("Last 30 days"))!;
    expect([before.from, before.to, daysIn(before)]).toEqual(["2026-10-23", "2026-11-21", 30]);
    expect(rangeBefore(preset("All time"))).toBeNull();
  });

  it("cuts a range into days, weeks or months that cover it exactly", () => {
    expect(buckets(preset("Last 7 days"))).toMatchObject({ unit: "day", bars: { length: 7 } });
    const weeks = buckets(preset("Last 30 days"));
    expect([weeks.unit, weeks.bars.length, weeks.bars[4].to]).toEqual(["week", 5, TODAY]);
    const months = buckets({ from: "2025-11-15", to: "2026-03-10" });
    expect(months.bars.map((bar) => bar.label)).toEqual(["Nov ’25", "Dec ’25", "Jan ’26", "Feb ’26", "Mar ’26"]);
    expect([months.bars[0].from, months.bars[0].to, months.bars[4].to]).toEqual([
      "2025-11-15",
      "2025-11-30",
      "2026-03-10",
    ]);
  });

  it("writes the dates with the year once when it is the same", () => {
    expect(datesLabel({ from: "2026-09-23", to: TODAY })).toBe("Sep 23 – Dec 21, 2026");
    expect(datesLabel({ from: "2025-12-30", to: "2026-01-02" })).toBe("Dec 30, 2025 – Jan 2, 2026");
  });
});

describe("sales figures", () => {
  const sales = [
    sale({ lot: "TEST A", sport: "Hockey" }),
    sale({ lot: "TEST A", price_cents: 3000, net_cents: 2500, days_to_sell: null }),
    sale({ lot: "TEST B", channel: "unknown", price_cents: 500, net_cents: 200, days_to_sell: 30 }),
  ];

  it("works out every tile", () => {
    const figure = (key: Parameters<typeof metricOf>[1]) => show(key, metricOf(sales, key, 14));
    expect(figure("cards")).toBe("3");
    expect(figure("sales")).toBe("$45");
    expect(figure("gross")).toBe("$36");
    expect(figure("profit")).toBe("$26");
    expect(figure("margin")).toBe("58%");
    expect(figure("average")).toBe("$8.67");
    expect(figure("feeRate")).toBe("22%");
    expect(figure("fees")).toBe("$10");
    expect(figure("pace")).toBe("1.5");
    expect(figure("days")).toBe("20 d");
  });

  it("shows a dash when there is nothing to work a figure out from", () => {
    expect(["margin", "average", "feeRate", "days"].map((key) => metricOf([], key as "margin", 7))).toEqual([
      null,
      null,
      null,
      null,
    ]);
    expect(show("margin", null)).toBe("—");
  });

  it("knows which direction is good", () => {
    expect(change("sales", 150, 100)).toEqual({ text: "▲ 50%", good: true });
    expect(change("fees", 150, 100)).toEqual({ text: "▲ 50%", good: false });
    expect(change("margin", 40, 45)).toEqual({ text: "▼ 5 pts", good: false });
    expect(change("profit", 50, -100)).toEqual({ text: "▲ 150%", good: true });
    expect(change("sales", 10, 0).good).toBeNull();
  });

  it("writes losses with a minus, and no minus on zero", () => {
    expect([money(-123456), money(-123456, true), money(-20)]).toEqual(["−$1,235", "−$1,234.56", "$0"]);
  });

  it("splits by group, leaves out groups that lost money, and gathers the small ones", () => {
    expect(slices(sales, "lot", "sales").map((slice) => [slice.label, slice.value])).toEqual([
      ["TEST A", 4000],
      ["TEST B", 500],
    ]);
    expect(slices(sales, "lot", "profit").map((slice) => slice.label)).toEqual(["TEST A"]);
    expect(slices(sales, "sport", "cards").map((slice) => slice.label)).toEqual(["No sport", "Hockey"]);
    const many = Array.from({ length: 9 }, (_, index) => sale({ lot: `TEST ${index}` }));
    const parts = slices(many, "lot", "cards");
    expect([parts.length, parts[6].label, parts[6].value, parts[6].canFilter]).toEqual([7, "Other", 3, false]);
  });

  it("filters by the group names the donut shows", () => {
    expect(applyFilters(sales, { channel: "Imported, unknown" })).toEqual([sales[2]]);
    expect(applyFilters(sales, { lot: "TEST A", sport: "No sport" })).toEqual([sales[1]]);
  });

  it("names the best lot only when there are lots to compare", () => {
    expect(insight(sales)).toContain("TEST A is the best earner");
    expect(insight(sales.slice(0, 2))).toBe("");
    expect(insight([])).toBe("");
  });
});

it("totals expenses by account, biggest first, with their months", () => {
  const row = (month: string, account_id: number, amount_cents: number) => ({
    month,
    account_id,
    code: "",
    name: `TEST ${account_id}`,
    amount_cents,
  });
  expect(expenseAccounts([row("2026-11", 1, 100), row("2026-11", 2, 900), row("2026-12", 1, 200)])).toEqual([
    { id: 2, name: "TEST 2", cents: 900, months: [{ label: "Nov 2026", cents: 900 }] },
    {
      id: 1,
      name: "TEST 1",
      cents: 300,
      months: [
        { label: "Nov 2026", cents: 100 },
        { label: "Dec 2026", cents: 200 },
      ],
    },
  ]);
});

it("lists only what needs attention, with the lot furthest from paid back", () => {
  const summary = {
    listed_without_price: 0,
    attention: { listed_too_long: 1, hold_unassigned: 5, at_grader: 0, whatnot_awaiting_payout: 0 },
    lot_returns: [
      { lot: "TEST A", return_percent: 20 },
      { lot: "TEST B", return_percent: -36 },
    ],
  } as InventorySummary;
  expect(attentionItems(summary).map((item) => item.title)).toEqual([
    "1 card listed 30+ days with no sale.",
    "TEST B is only 64% paid back.",
  ]);
});

describe("what is missing", () => {
  const everything = { cards: 5, recorded_sales: 2, sold_without_sale: 0, booked_expenses: 1, booked_purchases: 1 };

  it("says the inventory is empty, or how many sold cards have no date or price", () => {
    const text = (check: object) => missingFigure("sales", [], { ...everything, ...check })?.short;
    expect(text({ cards: 0 })).toBe("The inventory database is empty");
    expect(text({ recorded_sales: 0, sold_without_sale: 3 })).toBe("3 sold cards have no sold date or price");
    // Other sales are on record, so these dates are simply empty.
    expect(text({ sold_without_sale: 3 })).toBeUndefined();
    expect(missingFigure("sales", [], everything)).toBeNull();
  });

  it("asks for fees or purchase dates only when no sale has them", () => {
    const unknown = sale({ fees_known: false, days_to_sell: null });
    expect(missingFigure("fees", [unknown], everything)?.short).toBe("No fees recorded on these sales");
    expect(missingFigure("days", [unknown], everything)?.short).toBe("No purchase date on these cards");
    expect(missingFigure("sales", [unknown], everything)).toBeNull();
    expect(missingFigure("fees", [unknown, sale({})], everything)).toBeNull();
    expect(incomplete([unknown, sale({})], { ...everything, sold_without_sale: 2 }).map((note) => note.short)).toEqual([
      "2 sold cards have no sold date or price",
      "Fees not known for 1 sold card",
      "Days to sell leaves out 1 sold card: no purchase date",
    ]);
    // 20% on the sale whose fees are known, not 10% over both.
    expect(metricOf([unknown, sale({ net_cents: 800 })], "feeRate", 30)).toBe(20);
  });

  it("says when part of a split has no name", () => {
    expect(missingSplit("sport", [sale({}), sale({ sport: "Hockey" })])?.short).toBe(
      "No sport filled in on 1 sold card",
    );
    expect(missingSplit("lot", [sale({})])).toBeNull();
  });
});
