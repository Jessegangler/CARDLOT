import { describe, expect, it } from "vitest";
import type { Statement, StatementRow } from "../bookkeeping/api";
import { inOneSentence, linesOf, monthAfter, readKeptYear, usualMonth } from "./keptLogic";
import type { MonthBeside } from "./performanceApi";

const MONTHS = ["2026-01", "2026-02", "2026-03", "2026-04"];
let nextId = 1;
const heading = (label: string): StatementRow => ({
  kind: "heading",
  label,
  level: 0,
  amounts: [],
  account_id: null,
  code: null,
  account_type: "",
});
/** Amounts from January on; the report has them the other way round. */
const account = (code: string | null, ...cents: number[]): StatementRow => ({
  ...heading(`TEST ${code}`),
  kind: "account",
  code,
  amounts: cents.reverse(),
  account_id: nextId++,
});
const total = (kind: "total" | "result", label: string, ...cents: number[]): StatementRow => ({
  ...heading(label),
  kind,
  amounts: cents.reverse(),
});

/** As the server sends it: a $1,200 yearly bill (6200) in March, and 6999, an account made last week. */
const REPORT: Statement = {
  key: "profit-and-loss",
  title: "Profit and Loss",
  period: "",
  columns: [...MONTHS].reverse().map((month) => ({ label: "", date_from: `${month}-01`, date_to: `${month}-28` })),
  rows: [
    heading("Income"),
    account("4000", 0, 100000, 200000, 0),
    account("4110", 0, 501, 0, 0),
    total("total", "Total Income", 0, 100501, 200000, 0),
    heading("Cost of Goods Sold"),
    account("5000", 0, 40000, 110000, 0),
    account("5100", 0, 1000, 0, 0),
    account("5300", 0, 2000, 5000, 0),
    total("total", "Total Cost of Goods Sold", 0, 43000, 115000, 0),
    total("result", "Gross Profit", 0, 57501, 85000, 0),
    heading("Operating Expenses"),
    account("6040", 0, 1000, 0, 0),
    account("6041", 0, 3000, 12000, 0),
    account("6042", 0, 500, 8000, 0),
    account("6200", 0, 0, 120000, 0),
    account("6999", 0, 3000, 0, 0),
    account(null, 0, 0, 700, 0),
    total("total", "Total Operating Expenses", 0, 7500, 140700, 0),
    total("result", "Operating Income", 0, 50001, -55700, 0),
    heading("Other Income"),
    account("7000", 0, 25, 0, 0),
    total("total", "Total Other Income", 0, 25, 0, 0),
    total("result", "Net Income", 0, 50026, -55700, 0),
  ],
};
const beside = (...booked: number[]): MonthBeside[] =>
  booked.map((count, index) => ({
    month: MONTHS[index],
    new_cards_cents: 0,
    sales_tax_cents: 0,
    draws_cents: 0,
    booked: count,
    drafts: 0,
  }));

describe("what we kept", () => {
  const year = readKeptYear(REPORT);

  it("comes to the Profit and Loss's net income, for every month and for the year", () => {
    expect(year.months).toEqual(MONTHS);
    expect(MONTHS.map((_, index) => linesOf(year, index).kept)).toEqual([0, 50026, -55700, 0]);
    expect(linesOf(year).kept).toBe(50026 - 55700);
    expect(linesOf(year, 1)).toEqual({
      sold: 100501,
      cardCost: 41000,
      selling: 6500,
      left: 53001,
      running: 3000,
      otherIncome: 25,
      kept: 50026,
    });
    // The new account and the one without a code are in running costs by themselves.
    expect(year.running.map((category) => category.name)).toEqual(["TEST 6200", "TEST 6999", "TEST null"]);
    expect(year.hasFigures).toEqual([false, true, true, false]);
  });

  it("spreads a yearly bill over the months since the first one with anything booked", () => {
    const booked = beside(0, 4, 9, 0);
    expect(usualMonth(year, booked, 0)).toBeNull();
    const march = usualMonth(year, booked, 2)!;
    expect(march).toMatchObject({ months: 2, rough: true, running: 61850, kept: 65000 - 61850 });
    expect(march.of(year.running[0])).toBe(60000);
    // A month without sales or costs still counts as one the bill is spread over.
    expect(usualMonth(year, booked, 3)).toMatchObject({ months: 3, rough: false, running: 41233 });
    expect(linesOf(year, 2).running).toBe(120700);
  });

  it("says it in one sentence, for a profit, a loss and a month without sales", () => {
    const lines = { sold: 200000, cardCost: 110000, selling: 25000, left: 65000, running: 30000, otherIncome: 0 };
    expect(inOneSentence({ ...lines, kept: 35000 }, "In October")).toBe(
      "In October you spent $1,650 to sell $2,000, and kept $350.",
    );
    expect(inOneSentence({ ...lines, running: 75000, kept: -10000 }, "So far in May")).toBe(
      "So far in May you spent $2,100 to sell $2,000, and lost $100.",
    );
    const none = { sold: 0, cardCost: 0, selling: 0, left: 0, running: 5000, otherIncome: 0, kept: -5000 };
    expect(inOneSentence(none, "In June")).toBe("In June you sold nothing, and the costs were $50.");
  });

  it("goes from month to month over a new year", () => {
    expect([monthAfter("2026-12", 1), monthAfter("2026-01", -1), monthAfter("2026-05", -12)]).toEqual([
      "2027-01",
      "2025-12",
      "2025-05",
    ]);
  });
});
