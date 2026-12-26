/**
 * Expense rules (flowchart page B6, section A: a business expense, with its receipt).
 * The kind of expense picks the account (backend/cardlot/services/expense_kinds.py); sales tax paid goes to 6391; the total is credited to whatever paid for it. Unknown goes to 9000 Clearing for Jesse, never a guess.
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
  pickPersonalChoice,
} from "../../inventory/purchase/purchaseLogic";
import type { CompanyDocument } from "../documents/documentsApi";
import { costText } from "../documents/expiry";
import type { ExpenseKind } from "./expenseKindsApi";

/** The key of the kind for who isn't sure. The server always has it. */
export const UNKNOWN_KIND = "unknown";

export interface ExpenseInput {
  /** The key of an `ExpenseKind`, or "" while none is picked. */
  category: string;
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

export function buildExpensePreview(input: ExpenseInput, kinds: ExpenseKind[]): ExpensePreview {
  const problems: string[] = [];
  const warnings: string[] = [];
  const amount = parseDollarsToCents(input.amount);
  const salesTax = parseDollarsToCents(input.salesTax);
  const kind = kinds.find((each) => each.key === input.category);

  if (!kind) problems.push("Pick what the expense was for.");
  if (amount === null || amount <= 0) problems.push("Enter the amount, before sales tax.");
  if (salesTax === null) problems.push("Sales tax is not a dollar amount.");
  if (input.payment === "partner_personal" && input.personalChoice === null) {
    problems.push(pickPersonalChoice());
  }
  if (kind?.key === UNKNOWN_KIND) warnings.push("Goes to 9000 Clearing. The approver picks the right account.");
  if (!input.hasReceipt) warnings.push("No receipt photo. Add one if you have it.");

  const amountCents = amount ?? 0;
  const salesTaxCents = salesTax ?? 0;
  const lines: JournalLinePreview[] = [];
  if (kind && amountCents > 0) {
    lines.push({ account: kind.account, memo: kind.name, debitCents: amountCents, creditCents: 0 });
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

/** What the form starts with when an owner paid for renewing a paper (#234). */
export interface ExpenseStart {
  documentId: number;
  amount: string;
  note: string;
  /** The account picked on the paper, or "". */
  accountCode: string;
}

export function expenseForRenewal(document: CompanyDocument): ExpenseStart {
  return {
    documentId: document.id,
    amount: costText(document.renewal_cost_cents),
    note: `Renewing ${document.name}`,
    accountCode: document.cost_account_code,
  };
}

/** The kind that goes to this account, when just one does. */
export function kindForAccount(kinds: ExpenseKind[], accountCode: string): string {
  const fitting = kinds.filter((kind) => accountCode && kind.account_code === accountCode);
  return fitting.length === 1 ? fitting[0].key : "";
}
