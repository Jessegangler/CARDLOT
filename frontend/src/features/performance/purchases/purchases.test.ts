import { describe, expect, it } from "vitest";
import { overall, perCard, periodLabel, rangeFor, summarize, type PurchaseRow } from "./purchasesLogic";

function row(period: string, vendorId: number | null, vendor: string, channel: string, total: number): PurchaseRow {
  return {
    period,
    vendor_id: vendorId,
    vendor,
    channel,
    purchases: 1,
    cards: 2,
    cards_cents: total - 100,
    shipping_cents: 100,
    sales_tax_cents: 0,
    total_cents: total,
  };
}

const rows = [
  row("2026-11", 4, "Great Lakes Cards", "in_person", 5000),
  row("2026-12", null, "", "ebay", 1900),
  row("2026-12", 4, "Great Lakes Cards", "in_person", 6300),
  row("2026-12", 7, "Saginaw show table", "in_person", 2000),
];

describe("purchases summary", () => {
  it("labels months, quarters and years", () => {
    const labels = [periodLabel("2026-12"), periodLabel("2026-Q4"), periodLabel("2026")];
    expect(labels).toEqual(["Dec 2026", "Q4 2026", "2026"]);
  });

  it("groups by period, newest first, then biggest vendor first", () => {
    const periods = summarize(rows, "vendor");
    expect(periods.map((p) => `${p.label} ${p.totalCents}`)).toEqual(["Dec 2026 10200", "Nov 2026 5000"]);
    expect(periods[0].groups.map((g) => g.label)).toEqual(["Great Lakes Cards", "Saginaw show table", "No vendor"]);
  });

  it("can split by channel instead", () => {
    const periods = summarize(rows, "channel");
    expect(periods[0].groups.map((g) => `${g.label} ${g.totalCents}`)).toEqual(["In person 8300", "eBay 1900"]);
  });

  it("totals the whole range and the cost per card", () => {
    const { totals, groups } = overall(rows, "vendor");
    expect(totals.totalCents).toBe(15200);
    expect(totals.cards).toBe(8);
    expect(groups[0]).toEqual({
      key: "great lakes cards",
      label: "Great Lakes Cards",
      purchases: 2,
      cards: 4,
      cardsCents: 11100,
      shippingCents: 200,
      taxCents: 0,
      totalCents: 11300,
    });
    expect(perCard(totals)).toBe(1850);
    expect(perCard(overall([], "vendor").totals)).toBeNull();
  });

  it("works out the date ranges", () => {
    expect(rangeFor("this-year", "2026-12-21")).toEqual({ from: "2026-01-01", to: "2026-12-21" });
    expect(rangeFor("last-year", "2026-12-21")).toEqual({ from: "2025-01-01", to: "2025-12-31" });
    expect(rangeFor("12-months", "2026-12-21")).toEqual({ from: "2025-12-22", to: "2026-12-21" });
  });
});
