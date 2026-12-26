import { describe, expect, it } from "vitest";
import { buildExpenseRequest } from "./expenseApi";
import type { ExpenseKind } from "./expenseKindsApi";
import { buildExpensePreview as buildPreview, type ExpenseInput } from "./expenseLogic";

const KINDS: ExpenseKind[] = [
  {
    key: "shipping_supplies",
    name: "Shipping supplies",
    account_code: "6351",
    account: "6351 Shipping and Packaging Supplies",
    hidden: false,
  },
  { key: "unknown", name: "Not sure", account_code: "9000", account: "9000 Clearing", hidden: false },
];
const buildExpensePreview = (input: ExpenseInput) => buildPreview(input, KINDS);

const supplies: ExpenseInput = {
  category: "shipping_supplies",
  amount: "$24.99",
  salesTax: "$1.50",
  payment: "bank",
  partner: "lucas",
  personalChoice: null,
  hasReceipt: true,
};

describe("buildExpensePreview", () => {
  it("debits the category's account and sales tax, credits what paid", () => {
    const preview = buildExpensePreview(supplies);
    expect(preview.canSave).toBe(true);
    expect(preview.lines.map((line) => [line.account, line.debitCents, line.creditCents])).toEqual([
      ["6351 Shipping and Packaging Supplies", 2499, 0],
      ["6391 Sales Tax Paid on Purchase", 150, 0],
      ["Business bank account", 0, 2649],
    ]);
  });

  it("blocks Save with no category or no amount", () => {
    expect(buildExpensePreview({ ...supplies, category: "" }).canSave).toBe(false);
    expect(buildExpensePreview({ ...supplies, amount: "" }).canSave).toBe(false);
  });

  it("blocks a partner payment with no pay back or capital choice", () => {
    expect(buildExpensePreview({ ...supplies, payment: "partner_personal" }).canSave).toBe(false);
  });

  it("warns, without blocking, for an unknown category or a missing receipt", () => {
    const preview = buildExpensePreview({ ...supplies, category: "unknown", hasReceipt: false });
    expect(preview.canSave).toBe(true);
    expect(preview.warnings).toHaveLength(2);
    expect(preview.lines[0].account).toBe("9000 Clearing");
  });
});

describe("buildExpenseRequest", () => {
  it("sends whole cents, the category and the note", () => {
    const request = buildExpenseRequest({ ...supplies, entryDate: "2026-12-21", vendor: " Amazon ", note: "Mailers" });
    expect(request).toEqual({
      entry_date: "2026-12-21",
      reference: "Expense: Amazon",
      post_now: false,
      category: "shipping_supplies",
      amount_cents: 2499,
      sales_tax_cents: 150,
      payment: { method: "bank", partner: null, personal_choice: null },
      vendor_id: null,
      description: "Mailers",
    });
  });
});
