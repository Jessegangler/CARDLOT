/**
 * One buyer's sale at a show (#233): the cards, and one price for all of them with the sales tax inside. The price is
 * split over the cards by what each is roughly worth, as services/show_prices.py does when it books the sale. Pure
 * functions in whole cents.
 */

import type { CardRow } from "../cards/cardsApi";
import { formatCents, parseDollarsToCents } from "../purchase/purchaseLogic";
import type { SaleIn } from "./showModeApi";
import { newClientId, taxInsideCents, type ShowPayment, type ShowSale } from "./showModeLogic";

export interface SaleCard {
  id: number;
  serial: string;
  description: string;
  listed: boolean;
  /** What one card cost, and how much it counts when one price is split. */
  cost_cents: number;
  weight: number;
  group_count: number;
  /** What the buyer pays for this one, as typed. Empty: it shares what is left of the total. */
  paid: string;
}

/** The sale being typed. */
export interface Draft {
  /** Made here, so sending the sale twice books it once. */
  id: string;
  cards: SaleCard[];
  total: string;
  payment: ShowPayment;
  handed: string;
}

/** A sale that was "Sold" but isn't saved yet. `problem` is empty while it is on its way. */
export interface WaitingSale {
  draft: Draft;
  problem: string;
}

/** A card worth up to the first amount counts as the second. Above the last one it counts as its own price. */
const PRICE_RANGES = [
  [500, 300],
  [1500, 1000],
  [5000, 3000],
];

export function emptyDraft(): Draft {
  return { id: newClientId(), cards: [], total: "", payment: "show_cash", handed: "" };
}

export function saleCard(card: CardRow, paidCents: number | null = null): SaleCard {
  const cost = Math.floor(card.cost_cents / card.group_count);
  const worth = card.listed_price_cents || card.seen_sold_price_cents || cost;
  return {
    id: card.id,
    serial: card.serial,
    description: card.description,
    listed: card.status === "listed",
    cost_cents: cost,
    weight: PRICE_RANGES.find(([highest]) => worth <= highest)?.[1] ?? worth,
    group_count: card.group_count,
    paid: paidCents === null ? "" : (paidCents / 100).toFixed(2),
  };
}

/** A sale that was undone, ready to correct. */
export function draftOf(sale: ShowSale, cards: CardRow[]): Draft {
  const total = (sale.total_cents / 100).toFixed(2);
  const lines = cards.map((card, index) => saleCard(card, sale.lines[index].paid_cents));
  return { ...emptyDraft(), cards: lines, total, payment: sale.payment_method };
}

/** As `split_proportional` on the server: rounded down, and the cents left over go to the heaviest. */
export function splitByWeight(total: number, weights: number[]): number[] {
  const sum = weights.reduce((all, weight) => all + weight, 0);
  if (sum === 0)
    return weights.length
      ? splitByWeight(
          total,
          weights.map(() => 1),
        )
      : [];
  const shares = weights.map((weight) => Math.floor((total * weight) / sum));
  const left = total - shares.reduce((all, share) => all + share, 0);
  shares[weights.indexOf(Math.max(...weights))] += left;
  return shares;
}

export interface CheckedSale {
  totalCents: number;
  /** What the buyer pays for each card, tax included. */
  shares: number[];
  /** What is in the way of selling, or empty. */
  problem: string;
}

/** Works out what each card goes for. Without a total, the prices of the cards add up to it. */
export function checkSale(draft: Draft): CheckedSale {
  const typed = parseDollarsToCents(draft.total);
  const paid = draft.cards.map((card) => (card.paid.trim() ? parseDollarsToCents(card.paid) : undefined));
  const stop = (problem: string) => ({ totalCents: typed ?? 0, shares: [], problem });
  if (draft.cards.length === 0) return stop("Add a card first.");
  if (typed === null || paid.includes(null)) return stop("Type a price like 15 or 15.50.");
  const set = paid.reduce<number>((sum, one) => sum + (one ?? 0), 0);
  const free = draft.cards.filter((_, index) => paid[index] === undefined);
  const totalCents = draft.total.trim() || free.length ? typed : set;
  if (totalCents <= 0) return stop("Type what the buyer pays.");
  if (set > totalCents || (free.length === 0 && set !== totalCents)) {
    return { ...stop(`The cards add up to ${formatCents(set)}, not ${formatCents(totalCents)}.`), totalCents };
  }
  if (free.length > 0 && set === totalCents) {
    return { ...stop("Nothing is left for the other cards. Lower a price, or raise the total."), totalCents };
  }
  const rest = splitByWeight(
    totalCents - set,
    free.map((card) => card.weight),
  );
  let next = 0;
  return { totalCents, shares: paid.map((one) => one ?? rest[next++]), problem: "" };
}

/** Sold for less than it cost, once the tax is out? */
export function isBelowCost(card: SaleCard, shareCents: number): boolean {
  return shareCents - taxInsideCents(shareCents) < card.cost_cents;
}

export function toSend(draft: Draft): SaleIn {
  const cards = draft.cards.map((card) => ({
    card_id: card.id,
    paid_cents: card.paid.trim() ? parseDollarsToCents(card.paid) : null,
  }));
  return { client_id: draft.id, payment_method: draft.payment, total_cents: checkSale(draft).totalCents, cards };
}

/** The cards that can't be added again: every one there is, is in one of these sales already. */
export function usedUp(drafts: Draft[]): number[] {
  const cards = drafts.flatMap((draft) => draft.cards);
  return [...new Set(cards.map((card) => card.id))].filter((id) => {
    const same = cards.filter((card) => card.id === id);
    return same.length >= same[0].group_count;
  });
}

const STORAGE_KEY = "cardlot_show_sale";

/** What is typed or not saved yet, so a refresh in the middle loses nothing. */
export interface KeptSales {
  showId: number;
  draft: Draft;
  waiting: WaitingSale[];
  hideCosts: boolean;
}

export function keepSales(kept: KeptSales): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(kept));
  } catch {
    // Storage blocked: it is still on the screen.
  }
}

export function keptSales(showId: number): KeptSales {
  try {
    const kept = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null") as KeptSales | null;
    if (kept?.showId === showId && Array.isArray(kept.draft?.cards) && Array.isArray(kept.waiting)) return kept;
  } catch {
    // Storage blocked or holding junk.
  }
  return { showId, draft: emptyDraft(), waiting: [], hideCosts: false };
}
