/** Wording and sums for the low-value cards. Pure functions in whole cents. */

import { formatCents } from "../purchase/purchaseLogic";
import type { LowValueCards, LowValueMove } from "./lowValueApi";

type Pool = Pick<LowValueCards, "cards" | "cost_cents">;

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
export function takeOutNote(pool: Pool, cards: number | null): { ok: boolean; text: string } {
  if (cards === null) return { ok: false, text: "" };
  if (cards > pool.cards) return { ok: false, text: `Only ${pool.cards.toLocaleString("en-US")} are left.` };
  return { ok: true, text: `Their cost: ${formatCents(costOf(pool, cards))}` };
}

/** Warns when a cost said to be in the books already is more than the books have room for. */
export function alreadyInBooksWarning(books: LowValueCards["books"], costCents: number): string {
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
  if (move.kind === "sold") return `Sold at ${move.note}`;
  return move.note ? `Giveaway: ${move.note}` : "Giveaway";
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
    costCents: given.reduce((sum, move) => sum - move.cost_cents, 0),
    streams: new Set(given.filter((move) => move.show_id !== null).map((move) => move.show_id)).size,
  };
}
