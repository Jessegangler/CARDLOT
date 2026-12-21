/** How each lot is doing against what it cost. Pure functions, whole cents. */

import { daysIn } from "./dateRange";
import type { Lot } from "./performanceApi";

/** 64 = 64% of the lot's cost is back. null for a lot that cost nothing. */
export function paybackPercent(lot: Lot): number | null {
  return lot.cost_cents ? Math.round((100 * lot.received_cents) / lot.cost_cents) : null;
}

/** Where the lot stands, in a few words. */
export function lotStatus(lot: Lot): string {
  if (lot.sales_missing) return `${lot.sales_missing} sold without a price`;
  if (lot.paid_back_on && lot.bought_on) {
    return `Paid back in ${Math.max(0, daysIn({ from: lot.bought_on, to: lot.paid_back_on }) - 1)} days`;
  }
  if (lot.paid_back_on) return "Paid back";
  if (lot.cards_in_stock === 0) return "All gone, not paid back";
  return "Not paid back yet";
}

/** What is still to come in to cover the cost, 0 once paid back. */
export function stillToRecover(lot: Lot): number {
  return Math.max(0, lot.cost_cents - lot.received_cents);
}

/** Whether today's asking prices would cover what is still missing, before fees. null when it is already paid back. */
export function listingsCoverIt(lot: Lot): boolean | null {
  const needed = stillToRecover(lot);
  return needed === 0 ? null : lot.listed_value_cents >= needed;
}

export type LotOrder = "to_recover" | "payback" | "newest";

export function sortLots(lots: Lot[], order: LotOrder): Lot[] {
  const by: Record<LotOrder, (a: Lot, b: Lot) => number> = {
    to_recover: (a, b) => stillToRecover(b) - stillToRecover(a),
    payback: (a, b) => (paybackPercent(b) ?? -1) - (paybackPercent(a) ?? -1),
    newest: (a, b) => (b.bought_on ?? "").localeCompare(a.bought_on ?? ""),
  };
  return [...lots].sort((a, b) => by[order](a, b) || a.lot.localeCompare(b.lot));
}
