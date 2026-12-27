// The numbers behind Home's two boxes when opened (#137), kept apart from the components (HomeStatsOpen.tsx).

import { costOfCard, type CardRow } from "../inventory/cards/cardsApi";
import { BEGINNING, buckets, datesLabel, dayLabel, daysIn, type DateRange } from "../performance/dateRange";
import type { Sale } from "../performance/performanceApi";
import { total } from "../performance/salesLogic";

/** A card listed this long may need a new price. */
export const LONG_LISTED_DAYS = 30;

/** The chart's bars for the chosen dates. "All time" starts at the first sale, not at the beginning of the calendar. */
export function salesBars(range: DateRange, sales: Sale[]) {
  const firstSale = sales.reduce((first, sale) => (sale.sold_date < first ? sale.sold_date : first), range.to);
  return buckets({ from: range.from === BEGINNING ? firstSale : range.from, to: range.to });
}

/** Sales, profit and cards for the chosen bar's sales, or for all of them. */
export function salesSummary(sales: Sale[]) {
  return { sold: total(sales, "sales"), profit: total(sales, "profit"), cards: sales.length };
}

export type ListingSort = "days" | "price" | "cost";

/** Days from the listed date to today; null when the date isn't set. */
export function daysListed(card: CardRow, today: string): number | null {
  return card.listed_date ? daysIn({ from: card.listed_date, to: today }) - 1 : null;
}

/** Longest listed first by default; cards with nothing set go last whichever way. */
export function sortListings(cards: CardRow[], sort: ListingSort, today: string): CardRow[] {
  const value = (card: CardRow) =>
    sort === "days" ? daysListed(card, today) : sort === "price" ? card.listed_price_cents : card.cost_cents;
  return [...cards].sort((a, b) => (value(b) ?? -Infinity) - (value(a) ?? -Infinity) || a.id - b.id);
}

export function listingsSummary(cards: CardRow[], today: string) {
  return {
    count: cards.length,
    asking: cards.reduce((sum, card) => sum + (card.listed_price_cents ?? 0), 0),
    cost: cards.reduce((sum, card) => sum + costOfCard(card), 0),
    long: cards.filter((card) => (daysListed(card, today) ?? 0) >= LONG_LISTED_DAYS).length,
  };
}

/** When there really are no sales in the chosen dates, the dates are named, so a new period visibly changes the box. */
export function noSalesWords(range: Pick<DateRange, "from" | "to">): string {
  if (range.from === BEGINNING) return "No sales yet.";
  if (range.from === range.to) return `No sales on ${dayLabel(range.to, true)}.`;
  return `No sales from ${datesLabel(range).replace(" – ", " to ")}.`;
}
