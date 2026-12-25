import { describe, expect, it } from "vitest";
import type { Account, BalanceRow } from "../../api";
import { addDays, linesFromFile, linesFromTyped, problemWith, rowFromFile, totals, type Chart } from "./startLogic";

const CHART: Chart = {
  accounts: [
    { id: 1, name: "Test Bank", kind: "asset", active: true },
    { id: 2, name: "Sales Tax", kind: "liability", active: true },
  ] as Account[],
  kindByType: { Bank: "asset", "Current Liability": "liability", Equity: "capital" },
};

function row(name: string, cents: number, goesTo: Partial<BalanceRow>): BalanceRow {
  return {
    row: 1,
    number: "",
    name,
    amount_cents: cents,
    side_known: false,
    account_id: null,
    new_type: "",
    ...goesTo,
  };
}

describe("starting balances", () => {
  it("puts a plain amount on the side its account belongs on, and keeps a side the file gives", () => {
    const rows = [
      row("Test Bank", 100_00, { account_id: 1 }),
      row("Visa", 30_00, { new_type: "Current Liability" }),
      row("Tax refund due", 5_00, { account_id: 2, side_known: true }),
    ].map(rowFromFile);
    const lines = linesFromFile(rows, CHART);
    expect(lines.map((line) => line.debit_cents - line.credit_cents)).toEqual([100_00, -30_00, 5_00]);
    expect(lines[1]).toMatchObject({ account_id: null, new_name: "Visa", new_type: "Current Liability" });
    const turned = linesFromFile([{ ...rows[1], swapped: true }], CHART);
    expect(turned[0].debit_cents).toBe(30_00);
  });

  it("uses the chart's account for a typed name it has, and adds up what was had and owed", () => {
    const had = linesFromTyped([{ name: "test bank", amount: "$1,200.50" }], false, CHART);
    const owed = linesFromTyped([{ name: "Visa", amount: "200" }], true, CHART);
    expect(had[0].account_id).toBe(1);
    expect(totals([...had, ...owed])).toEqual({ debits: 1200_50, credits: 200_00, difference: 1000_50 });
  });

  it("stops on an amount it can't read, one without a name, and a name typed twice", () => {
    expect(problemWith([{ name: "Visa", amount: "abc" }], [])).toContain("not an amount");
    expect(problemWith([{ name: " ", amount: "5" }], [])).toContain("name");
    expect(
      problemWith(
        [1, 2].map(() => ({ name: "Visa", amount: "5" })),
        [],
      ),
    ).toContain("twice");
    expect(problemWith([{ name: "", amount: "" }], [""])).toBe("");
  });

  it("finds the day before across a month and a leap year", () => {
    expect(addDays("2028-03-01", -1)).toBe("2028-02-29");
  });
});
