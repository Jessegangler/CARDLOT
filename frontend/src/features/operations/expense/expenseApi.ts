/**
 * Sends an expense to the backend: POST /api/bookkeeping/events/expense.
 * Field names follow `ExpenseIn` in backend/cardlot/routes/events.py.
 * The receipt photo is sent after, to the new entry (lib/receiptsApi.ts).
 */

import { postJson } from "../../../lib/apiClient";
import { parseDollarsToCents } from "../../inventory/purchase/purchaseLogic";
import { UNKNOWN_KIND, type ExpenseInput } from "./expenseLogic";

const EXPENSE_PATH = "/api/bookkeeping/events/expense";

export interface ExpenseRequest {
  entry_date: string;
  reference: string;
  /** False: saved as a Draft for Jesse to post. */
  post_now: boolean;
  /** The key of an `ExpenseKind`. */
  category: string;
  amount_cents: number;
  sales_tax_cents: number;
  payment: { method: string; partner: string | null; personal_choice: string | null };
  /** A contact's id. Always null: the screen takes the vendor as text. */
  vendor_id: number | null;
  description: string;
}

export interface ExpenseForm extends ExpenseInput {
  entryDate: string;
  vendor: string;
  note: string;
}

/** Call only after the preview says the form can be saved. */
export function buildExpenseRequest(form: ExpenseForm): ExpenseRequest {
  const isPartnerPaid = form.payment === "partner_personal";
  const vendor = form.vendor.trim();
  return {
    entry_date: form.entryDate,
    reference: vendor ? `Expense: ${vendor}` : "Expense",
    post_now: false,
    category: form.category || UNKNOWN_KIND,
    amount_cents: parseDollarsToCents(form.amount) ?? 0,
    sales_tax_cents: parseDollarsToCents(form.salesTax) ?? 0,
    payment: {
      method: form.payment,
      partner: isPartnerPaid ? form.partner : null,
      personal_choice: isPartnerPaid ? form.personalChoice : null,
    },
    vendor_id: null,
    description: form.note.trim(),
  };
}

/** The part of the server's answer the screen uses: the new entry's id, to attach the receipt to. */
export interface ExpenseResponse {
  entry: { id: number };
}

export function postExpense(request: ExpenseRequest): Promise<ExpenseResponse> {
  return postJson<ExpenseResponse>(EXPENSE_PATH, request);
}
