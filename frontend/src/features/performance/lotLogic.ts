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
  if (lot.cards_in_stock === 0 && !lot.low_value_cost_cents) return "All gone, not paid back";
  return "Not paid back yet";
}

/** The server's name for binders of cards from several lots (services/low_value_cards.py). */
const MIXED_BINDERS = "Low-value binders";

/** Every lot's `stillToRecover`. Mixed binders are left out: their cost is in the lots their cards came from. */
export function totalToRecover(lots: Lot[]): number {
  return lots.filter((lot) => lot.lot !== MIXED_BINDERS).reduce((sum, lot) => sum + stillToRecover(lot), 0);
}

/** "$80 on logged cards, $120 in low-value cards". "" for a lot without low-value cards. */
export function costSplit(lot: Lot, money: (cents: number) => string): string {
  if (!lot.low_value_cost_cents) return "";
  const logged = money(lot.cost_cents - lot.low_value_cost_cents);
  return `${logged} on logged cards, ${money(lot.low_value_cost_cents)} in low-value cards`;
}

/** What was paid to buy the lot, before any grading. */
export function boughtFor(lot: Lot): number {
  return lot.logged_paid_cents + lot.low_value_cost_cents;
}

/** "Bought for $1,000 + grading $60 = $1,060 in it". "" when nothing came on top. */
export function costOnTop(lot: Lot, money: (cents: number) => string): string {
  const fees = lot.cost_cents - boughtFor(lot) - lot.grading_cents;
  if (!fees && !lot.grading_cents) return "";
  const parts = [`Bought for ${money(boughtFor(lot))}`];
  if (fees) parts.push(`fees ${money(fees)}`);
  if (lot.grading_cents) parts.push(`grading ${money(lot.grading_cents)}`);
  return `${parts.join(" + ")} = ${money(lot.cost_cents)} in it`;
}

/** The profit if the low-value cards bring in what they are worth, and the logged ones still here just their cost. */
export function profitWithTheRest(lot: Lot): number {
  return lot.received_cents + lot.low_value_worth_cents + lot.in_stock_cost_cents - lot.cost_cents;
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
