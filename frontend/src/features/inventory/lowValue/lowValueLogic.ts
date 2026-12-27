/** Wording and sums for the low-value cards. Pure functions in whole cents. */

import { countFilters } from "../cards/cardTableLogic";
import type { CardFilters } from "../cards/cardsApi";
import type { Lot } from "../../performance/performanceApi";
import { formatCents, parseDollarsToCents } from "../purchase/purchaseLogic";
import type { LowValueCards, LowValueMove, MonthSold } from "./lowValueApi";

/** With their cost: only for someone who may see it (#582). */
type Pool = { cards: number; cost_cents: number };

/** Null when the cost isn't sent. */
export const withCost = ({ cards, cost_cents }: Pick<LowValueCards, "cards" | "cost_cents">): Pool | null =>
  cost_cents === undefined ? null : { cards, cost_cents };

/** Reads a typed number of cards ("10,000"). Null when it is not a whole number above zero. */
export function parseCards(text: string): number | null {
  const cleaned = text.trim().replace(/,/g, "");
  return /^\d+$/.test(cleaned) && Number(cleaned) > 0 ? Number(cleaned) : null;
}

/** What this many cards cost at the pool's average, rounded like the server (services/low_value_cards.py). */
export function costOf(pool: Pool, cards: number): number {
  if (pool.cards === 0) return 0;
  return cards === pool.cards ? pool.cost_cents : Math.floor((pool.cost_cents * cards) / pool.cards);
}

/** Average cost per card. Under a dollar it is shown in tenths of a cent, because these cards cost very little. */
export function averageCost(pool: Pool): string {
  if (pool.cards === 0) return "—";
  const cents = pool.cost_cents / pool.cards;
  return cents < 100 ? `${cents.toFixed(1)}¢` : formatCents(Math.round(cents));
}

/** Shown before taking cards out: what they cost, or why they cannot leave. */
export function takeOutNote(
  pool: Pick<LowValueCards, "cards" | "cost_cents">,
  cards: number | null,
): { ok: boolean; text: string } {
  if (cards === null) return { ok: false, text: "" };
  if (cards > pool.cards) return { ok: false, text: `Only ${pool.cards.toLocaleString("en-US")} are left.` };
  const known = withCost(pool);
  return { ok: true, text: known ? `Their cost: ${formatCents(costOf(known, cards))}` : "" };
}

/** Warns when a cost said to be in the books already is more than the books have room for. */
export function alreadyInBooksWarning(books: LowValueCards["books"], costCents: number): string {
  if (!books) return ""; // not for this person to see (#582)
  const room = Math.max(0, books.difference_cents);
  if (costCents <= room) return "";
  return (
    `The books have ${formatCents(room)} of card cost with no card behind it, less than ${formatCents(costCents)}. ` +
    "You can still save, but month end will not match until the missing cost is booked."
  );
}

export function describeMove(move: LowValueMove): string {
  if (move.kind === "added") return move.note ? `Added: ${move.note}` : "Added";
  if (move.kind === "binder") return `Binder ${move.binder_serial}: ${move.binder_description}`;
  if (move.kind === "card") return `Logged on its own, ${move.binder_serial}: ${move.binder_description}`;
  if (move.kind === "sold") return `Sold: ${move.note}`;
  if (move.kind === "returned") return `Came back: ${move.note}`;
  if (move.kind === "lost") return `Lost or thrown away: ${move.note}`;
  if (move.kind === "counted") return `Count corrected: ${move.note}`;
  if (move.kind === "went back") return "Given back to their owner";
  return move.note ? `Giveaway: ${move.note}` : "Giveaway";
}

/** A sale or refund can't be taken back from the pile's own list. */
export function canUndoMove(move: LowValueMove): boolean {
  return move.kind !== "sold" && move.kind !== "returned";
}

/** What was counted against what CARDLOT expected. `missing` is below zero when there are more. */
export function checkCount(
  expected: Pool,
  typed: string,
): { counted: number | null; missing: number; costCents: number } {
  const text = typed.trim();
  const counted = text === "0" ? 0 : parseCards(text);
  if (counted === null) return { counted, missing: 0, costCents: 0 };
  const missing = expected.cards - counted;
  return { counted, missing, costCents: missing > 0 ? costOf(expected, missing) : 0 };
}

/** What was sold each month with its price, or null for someone who doesn't get the prices. */
export function withPrice(sold: MonthSold[]): { cards: number; price_cents: number }[] | null {
  const priced = sold.flatMap(({ cards, price_cents }) => (price_cents === undefined ? [] : [{ cards, price_cents }]));
  return priced.length === sold.length ? priced : null;
}

/** The average price of a low-value card: "12.5¢". */
export function averagePrice(sold: { cards: number; price_cents: number }[]): string {
  const total = (value: (each: { cards: number; price_cents: number }) => number) =>
    sold.reduce((sum, each) => sum + value(each), 0);
  return averageCost({ cards: total((each) => each.cards), cost_cents: total((each) => each.price_cents) });
}

/** An amount as its box holds it: "12.50". */
export function amountText(cents: number): string {
  return (cents / 100).toFixed(2);
}

/** The lots that have low-value cards. */
export function withLowValue(lots: Lot[]): Lot[] {
  return lots.filter((lot) => lot.low_value_cost_cents > 0);
}

/** Reads what was typed for a lot: the part in low-value cards, or what is wrong. */
export function checkLotCost(lot: Lot | null, share: string, count: string): { shareCents: number; problem: string } {
  if (!lot || share.trim() === "") return { shareCents: 0, problem: "" };
  if (share.trim().startsWith("-")) {
    return {
      shareCents: 0,
      problem: `The cards you logged from this lot already cost ${formatCents(lot.logged_paid_cents)}, more than that.`,
    };
  }
  const shareCents = parseDollarsToCents(share);
  if (shareCents === null) return { shareCents: 0, problem: "Type a dollar amount." };
  if (count.trim() && parseCards(count) === null) return { shareCents, problem: "Type a whole number of cards." };
  return { shareCents, problem: "" };
}

/**
 * What a card pulled out starts at: the average of its lot, or of the pile when no lot is picked. Null when nobody
 * counted the lot's cards, so a person types it. The last card takes everything that is left.
 */
export function startingCost(pool: LowValueCards, lot: Lot | null): number | null {
  const known = withCost(pool);
  if (known === null) return null;
  if (known.cards === 1) return known.cost_cents;
  if (!lot) return Math.min(costOf(known, 1), pool.no_lot_cents ?? 0);
  if (!lot.low_value_cards) return null;
  return costOf({ cards: lot.low_value_cards, cost_cents: lot.low_value_cost_cents }, 1);
}

/** The most a card pulled out can cost: what is left of its lot, or of the part of the pile without a lot. */
export function mostItCanCost(pool: LowValueCards, lot: Lot | null): number {
  return Math.min(pool.cost_cents ?? 0, lot ? lot.low_value_cost_cents : (pool.no_lot_cents ?? 0));
}

export function signedCards(cards: number): string {
  return `${cards < 0 ? "−" : "+"}${Math.abs(cards).toLocaleString("en-US")}`;
}

export interface GiveawayTotals {
  cards: number;
  costCents: number;
  streams: number;
}

export function giveawayTotals(moves: LowValueMove[]): GiveawayTotals {
  const given = moves.filter((move) => move.kind === "giveaway");
  return {
    cards: given.reduce((sum, move) => sum - move.cards, 0),
    costCents: given.reduce((sum, move) => sum - (move.cost_cents ?? 0), 0),
    streams: new Set(given.filter((move) => move.show_id !== null).map((move) => move.show_id)).size,
  };
}

/** The pile has its own row above the card table. It has no player, status or price, so any search or filter hides it,
 * except picking one lot, which shows that lot's part. */
export function showsPile(view: string, search: string, filters: CardFilters): boolean {
  if ((view !== "in_stock" && view !== "all") || search.trim()) return false;
  return countFilters(filters) === (filters.lot.length === 1 ? 1 : 0);
}
