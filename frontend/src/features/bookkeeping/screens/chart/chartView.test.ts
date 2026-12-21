import { describe, expect, it } from "vitest";
import type { Account } from "../../api";
import { DEFAULT_SORT, nextSort, tabCounts, visibleAccounts } from "./chartView";

function account(overrides: Partial<Account>): Account {
  return {
    id: 1,
    code: "6000",
    name: "Advertising",
    kind: "expense",
    xero_type: "Expense",
    description: "",
    tax_rate: "Tax Exempt (0%)",
    bank_account_number: "",
    is_bank: false,
    active: true,
    ytd_cents: 0,
    can_delete: true,
    used_by_posting_rules: false,
    ...overrides,
  };
}

const CHART = [
  account({ id: 1, code: "6000", name: "Advertising", ytd_cents: 500 }),
  account({
    id: 2,
    code: "5000",
    name: "Cost of Goods Sold",
    kind: "cost",
    xero_type: "Direct Costs",
    ytd_cents: 9000,
  }),
  account({ id: 3, code: null, name: "PayPal", kind: "asset", xero_type: "Bank", is_bank: true }),
  account({ id: 4, code: "1290", name: "Card Inventory", kind: "asset", xero_type: "Current Asset" }),
  account({ id: 5, code: "4300", name: "Old Refunds", kind: "income", xero_type: "Revenue", active: false }),
  account({ id: 6, code: "10000", name: "Late Code", description: "postage" }),
];

const ids = (accounts: Account[]) => accounts.map((item) => item.id);

describe("chart of accounts view", () => {
  it("lists bank accounts first, then codes in number order", () => {
    expect(ids(visibleAccounts(CHART, "all", "", DEFAULT_SORT))).toEqual([3, 4, 2, 1, 6]);
  });

  it("shows direct costs and expenses on the Expenses tab, archived accounts only on Archive", () => {
    expect(ids(visibleAccounts(CHART, "expenses", "", DEFAULT_SORT))).toEqual([2, 1, 6]);
    expect(ids(visibleAccounts(CHART, "revenue", "", DEFAULT_SORT))).toEqual([]);
    expect(ids(visibleAccounts(CHART, "archived", "", DEFAULT_SORT))).toEqual([5]);
  });

  it("searches code, name, type and description", () => {
    expect(ids(visibleAccounts(CHART, "all", "postage", DEFAULT_SORT))).toEqual([6]);
    expect(ids(visibleAccounts(CHART, "all", "direct", DEFAULT_SORT))).toEqual([2]);
  });

  it("sorts by YTD, and a second click turns the order around", () => {
    const byYtd = nextSort(DEFAULT_SORT, "ytd_cents");
    expect(ids(visibleAccounts(CHART, "expenses", "", byYtd))).toEqual([6, 1, 2]);
    expect(ids(visibleAccounts(CHART, "expenses", "", nextSort(byYtd, "ytd_cents")))).toEqual([2, 1, 6]);
  });

  it("counts each tab", () => {
    expect(tabCounts(CHART)).toMatchObject({ all: 5, assets: 2, expenses: 3, archived: 1 });
  });
});
