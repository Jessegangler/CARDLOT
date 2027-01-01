/** The inventory dashboard's figures: GET /api/inventory/summary (backend/cardlot/services/inventory_summary.py). */

import { getJson } from "../../../lib/apiClient";

/** What cards cost, what sold and the profit are left out for someone who may not see them (#582). */
export interface InventorySummary {
  cards_in_stock: number;
  /** Everything in stock, the low-value cards included. */
  cost_in_stock_cents?: number;
  /** Cards kept only by count. They are in no other figure here. */
  low_value: { cards: number; cost_cents?: number };
  cards_listed: number;
  listed_value_cents: number;
  listed_without_price: number;
  sold_this_month: { cards: number; sales_cents?: number; profit_cents?: number };
  /** Null when there is nothing to work it out from yet. */
  sell_through_percent: number | null;
  average_days_to_sell: number | null;
  /** The next cards due back from a grader, late or not. */
  next_grading_return: { grader: string; expected_return: string; cards: number } | null;
  /** The first Whatnot show whose results aren't saved yet. */
  next_show: { id: number; name: string; show_date: string; cards: number } | null;
  attention: { listed_too_long: number; hold_unassigned: number; at_grader: number; whatnot_awaiting_payout: number };
  stock_by_age: { label: string; cards: number }[];
  /** Highest cost first; `sport` is empty for cards with none filled in. */
  stock_by_sport?: { sport: string; cost_cents: number }[];
  recently_added: { id: number; serial: string; description: string }[];
  /** Best return first. */
  lot_returns?: { lot: string; return_percent: number }[];
}

/** Cards put up for sale in these dates, and how many of them sold (#268). */
export const loadListedBetween = (from: string, to: string) =>
  getJson<{ listed: number; sold: number }>(`/api/inventory/listed-between?date_from=${from}&date_to=${to}`);

export function loadInventorySummary(): Promise<InventorySummary> {
  return getJson<InventorySummary>("/api/inventory/summary");
}
