/** Picking lots, and what each card in a lot is worth to us. Pure functions, whole cents. */

import type { Lot, Sale } from "../../performance/performanceApi";
import type { CardRow } from "../cards/cardsApi";

export const MIN_TO_COMPARE = 2;

/** Adds the lot, or takes it off when it is already picked. */
export function toggled(picked: string[], lot: string): string[] {
  return picked.includes(lot) ? picked.filter((one) => one !== lot) : [...picked, lot];
}

/** The picked lots in the order they were clicked. A lot that is gone after a reload is left out. */
export function pickedLots(lots: Lot[], picked: string[]): Lot[] {
  return picked.flatMap((name) => lots.find((lot) => lot.lot === name) ?? []);
}

export interface LotCard {
  card: CardRow;
  /** What its sales came to, or null when no sale is recorded. A group of cards can have several. */
  sold: { price_cents: number; profit_cents: number } | null;
}

export function withSales(cards: CardRow[], sales: Sale[]): LotCard[] {
  const totals = new Map<number, { price_cents: number; profit_cents: number }>();
  for (const sale of sales) {
    const total = totals.get(sale.card_id) ?? { price_cents: 0, profit_cents: 0 };
    totals.set(sale.card_id, {
      price_cents: total.price_cents + sale.price_cents,
      profit_cents: total.profit_cents + sale.profit_cents,
    });
  }
  return cards.map((card) => ({ card, sold: totals.get(card.id) ?? null }));
}
