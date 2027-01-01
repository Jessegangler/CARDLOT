import { describe, expect, it } from "vitest";
import { compareAccounts, unbookedFees, usualExpensesNotIn } from "./breakdownLogic";
import type { ExpenseRow, Sale } from "./performanceApi";

const sale = (sold_date: string, channel: string): Sale => ({
  card_id: 1,
  serial: "CL-000001",
  description: "TEST card",
  sport: "",
  lot: "",
  channel,
  sold_date,
  price_cents: 500,
  net_cents: 400,
  fees_known: true,
  cost_cents: 300,
  profit_cents: 100,
  days_to_sell: null,
  from_sheet: true,
});
const booked = (code: string): ExpenseRow => ({
  month: "2026-12",
  account_id: 1,
  code,
  name: "TEST account",
  amount_cents: 100,
});

describe("fees that are not booked", () => {
  const sales = [sale("2026-10-05", "ebay"), sale("2026-12-01", "whatnot"), sale("2026-12-02", "ebay")];
  const months = (rows: ExpenseRow[]) => unbookedFees(sales, rows).map((row) => [row.month, row.name]);

  it("adds them up by month and channel", () => {
    expect(months([])).toEqual([
      ["2026-10", "eBay fees and shipping (spreadsheet)"],
      ["2026-12", "Whatnot fees and shipping (spreadsheet)"],
      ["2026-12", "eBay fees and shipping (spreadsheet)"],
    ]);
  });

  it("leaves out sales made in the app: their fees are in the books, whatever the account", () => {
    expect(unbookedFees([{ ...sale("2026-12-01", "consignment"), from_sheet: false }], [])).toEqual([]);
  });

  it("leaves out a month once its selling fees are booked, and only then", () => {
    expect(months([booked("6041")])).toEqual([["2026-10", "eBay fees and shipping (spreadsheet)"]]);
    expect(months([booked("6110")])).toHaveLength(3);
  });
});

describe("usual expenses", () => {
  it("are listed at zero until one is booked", () => {
    expect(usualExpensesNotIn([]).map((row) => row.name)).toContain("Dues and Subscriptions");
    const rows = [booked("6110"), ...usualExpensesNotIn([booked("6110")])];
    expect(rows.filter((row) => row.code === "6110")).toEqual([booked("6110")]);
    expect(compareAccounts(rows, [])[0]).toMatchObject({ name: "TEST account", cents: 100 });
  });
});
