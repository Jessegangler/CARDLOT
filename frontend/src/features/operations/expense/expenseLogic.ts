/**
 * Expense rules (flowchart page B6, section A: a business expense, with its receipt).
 * The category picks the account (backend `ACCOUNT_BY_CATEGORY` in services/expenses.py); sales tax paid goes to
 * 6391; the total is credited to whatever paid for it. Unknown goes to 9000 Clearing for Jesse, never a guess.
 * Pure functions in whole cents.
 */

import {
  ACCOUNT_SALES_TAX_PAID,
  creditAccount,
  parseDollarsToCents,
  type JournalLinePreview,
  type PartnerName,
  type PaymentMethod,
  type PersonalPaymentChoice,
} from "../../inventory/purchase/purchaseLogic";

export type ExpenseCategory =
  | "shipping_supplies"
  | "postage_and_labels"
  | "equipment_and_storage"
  | "computers"
  | "software_and_subscriptions"
  | "meals"
  | "tax_preparer"
  | "startup"
  | "merchant_fees"
  | "paypal_fees"
  | "booth_and_table_fees"
  | "mileage_parking_tolls"
  | "bank_fees"
  | "charity"
  | "unknown";

/** In the order the screen lists them: the everyday ones first (page 6: supplies, postage, fees and dues). */
export const CATEGORIES: { value: ExpenseCategory; label: string; account: string }[] = [
  {
    value: "shipping_supplies",
    label: "Shipping supplies (mailers, top loaders, tape)",
    account: "6351 Shipping and Packaging Supplies",
  },
  { value: "postage_and_labels", label: "Postage and labels", account: "5300 Shipping and Postage" },
  { value: "software_and_subscriptions", label: "Subscriptions (PSA, Xero)", account: "6110 Dues and Subscriptions" },
  { value: "booth_and_table_fees", label: "Show table or booth fee", account: "6160 Licenses and Fees" },
  { value: "mileage_parking_tolls", label: "Parking and tolls", account: "6440 Vehicle Expense" },
  { value: "equipment_and_storage", label: "Equipment and storage", account: "6140 Equipment and Tools" },
  { value: "computers", label: "Computer", account: "1510 Computer Equipment" },
  { value: "meals", label: "Meals", account: "6230 Meals" },
  { value: "tax_preparer", label: "Tax preparer", account: "6290 Professional Fees" },
  { value: "startup", label: "Startup cost", account: "6005 Startup Costs" },
  { value: "merchant_fees", label: "Merchant fees", account: "6040 Merchant Fees" },
  { value: "paypal_fees", label: "PayPal fees", account: "8201 PayPal Fees" },
  { value: "bank_fees", label: "Bank fees", account: "6030 Bank Fees" },
  { value: "charity", label: "Charity", account: "8000 Charitable Contributions" },
  { value: "unknown", label: "Not sure (the approver sorts it)", account: "9000 Clearing" },
];

export interface ExpenseInput {
  category: ExpenseCategory | "";
  amount: string;
  salesTax: string;
  payment: PaymentMethod;
  partner: PartnerName;
  personalChoice: PersonalPaymentChoice;
  hasReceipt: boolean;
}

export interface ExpensePreview {
  lines: JournalLinePreview[];
  amountCents: number;
  salesTaxCents: number;
  problems: string[];
  warnings: string[];
  canSave: boolean;
}

export function buildExpensePreview(input: ExpenseInput): ExpensePreview {
  const problems: string[] = [];
  const warnings: string[] = [];
  const amount = parseDollarsToCents(input.amount);
  const salesTax = parseDollarsToCents(input.salesTax);
  const category = CATEGORIES.find((each) => each.value === input.category);

  if (!category) problems.push("Pick what the expense was for.");
  if (amount === null || amount <= 0) problems.push("Enter the amount, before sales tax.");
  if (salesTax === null) problems.push("Sales tax is not a dollar amount.");
  if (input.payment === "partner_personal" && input.personalChoice === null) {
    problems.push("A partner paid personally: pick pay back or add to capital.");
  }
  if (input.category === "unknown") warnings.push("Goes to 9000 Clearing. The approver picks the right account.");
  if (!input.hasReceipt) warnings.push("No receipt photo. Add one if you have it.");

  const amountCents = amount ?? 0;
  const salesTaxCents = salesTax ?? 0;
  const lines: JournalLinePreview[] = [];
  if (category && amountCents > 0) {
    lines.push({ account: category.account, memo: category.label, debitCents: amountCents, creditCents: 0 });
  }
  if (salesTaxCents > 0) {
    lines.push({ account: ACCOUNT_SALES_TAX_PAID, memo: "Sales tax paid", debitCents: salesTaxCents, creditCents: 0 });
  }
  if (amountCents + salesTaxCents > 0) {
    lines.push({
      account: creditAccount(input),
      memo: "Paid",
      debitCents: 0,
      creditCents: amountCents + salesTaxCents,
    });
  }
  return { lines, amountCents, salesTaxCents, problems, warnings, canSave: problems.length === 0 };
}
