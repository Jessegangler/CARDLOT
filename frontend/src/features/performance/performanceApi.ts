/** What the Performance tab loads: sales and expenses (backend/cardlot/routes/performance.py). Whole cents. */

import { getJson } from "../../lib/apiClient";

/** One card sold and kept sold. */
export interface Sale {
  card_id: number;
  serial: string;
  description: string;
  sport: string;
  lot: string;
  /** "unknown" for a sale that came in with the inventory sheet, which doesn't say where a card sold. */
  channel: string;
  sold_date: string;
  price_cents: number;
  /** After fees and shipping; the sold price while the fees are not known. */
  net_cents: number;
  fees_known: boolean;
  cost_cents: number;
  profit_cents: number;
  days_to_sell: number | null;
}

/** One expense account's booked total in one month ("2026-12"). */
export interface ExpenseRow {
  month: string;
  account_id: number;
  code: string;
  name: string;
  amount_cents: number;
}

/** What there is to work with, so an empty figure can say what to import. */
export interface DataCheck {
  cards: number;
  /** Cards that came in as sold, without a sold price or date. */
  sold_without_sale: number;
  booked_expenses: number;
  booked_purchases: number;
}

export function loadDataCheck(): Promise<DataCheck> {
  return getJson<DataCheck>("/api/performance/data-check");
}

export function loadSales(from: string, to: string): Promise<Sale[]> {
  return getJson<Sale[]>(`/api/performance/sales?date_from=${from}&date_to=${to}`);
}

export function loadExpenses(from: string, to: string): Promise<ExpenseRow[]> {
  return getJson<ExpenseRow[]>(`/api/performance/expenses?date_from=${from}&date_to=${to}`);
}
