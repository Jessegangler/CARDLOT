/**
 * One buyer's sale at a show (#233): the cards, and one price for all of them with the sales tax inside. The price is
 * split over the cards by what each is roughly worth, as services/show_prices.py does when it books the sale. Pure
 * functions in whole cents.
 */

import type { CardRow } from "../cards/cardsApi";
import { costOf } from "../lowValue/lowValueLogic";
import { formatCents, parseDollarsToCents } from "../purchase/purchaseLogic";
import type { SaleIn } from "./showModeApi";
import { newClientId, taxInsideCents, type ShowPayment, type ShowSale } from "./showModeLogic";

/** How many low-value cards there are, and what they cost together. */
export interface Pile {
  cards: number;
  cost_cents: number;
}

/** One line of the sale: a card, or `count` cards from the low-value pile (then without an `id`). */
export interface SaleCard {
  id: number | null;
  count: number;
  serial: string;
  description: string;
  listed: boolean;
  /** What it cost (all of them, from the pile), and how much it counts when one price is split. */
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
  /** Only if someone types it. */
  buyer: string;
}

/** A sale that was "Sold" but isn't saved yet. `problem` is empty while it is on its way. */
export interface WaitingSale {
  draft: Draft;
  problem: string;
}

/** What the server calls pile cards without a name of their own (services/card_shows.py). */
const PILE_NAME = "Low-value cards";

/** A card worth up to the first amount counts as the second. Above the last one it counts as its own price. */
const PRICE_RANGES = [
  [500, 300],
  [1500, 1000],
  [5000, 3000],
];

export function emptyDraft(): Draft {
  return { id: newClientId(), cards: [], total: "", payment: "show_cash", handed: "", buyer: "" };
}

export function saleCard(card: CardRow, paidCents: number | null = null): SaleCard {
  const cost = Math.floor(card.cost_cents / card.group_count);
  const worth = card.listed_price_cents || card.seen_sold_price_cents || cost;
  return {
    id: card.id,
    count: 1,
    serial: card.serial,
    description: card.description,
    listed: card.status === "listed",
    cost_cents: cost,
    weight: PRICE_RANGES.find(([highest]) => worth <= highest)?.[1] ?? worth,
    group_count: card.group_count,
    paid: typedPrice(paidCents),
  };
}

export const typedPrice = (cents: number | null) => (cents === null ? "" : (cents / 100).toFixed(2));

/** Cards from the low-value pile. `name` is for one that isn't in CARDLOT, if someone types it. */
export function pileCard(pile: Pile, count: number, name: string, paidCents: number | null = null): SaleCard {
  return {
    id: null,
    count,
    serial: "",
    description: name.trim() || PILE_NAME,
    listed: false,
    cost_cents: costOf(pile, Math.min(count, pile.cards)),
    weight: pile.cards ? Math.floor((pile.cost_cents * count) / pile.cards) : 0,
    group_count: count,
    paid: typedPrice(paidCents),
  };
}

/** What a line is called on the screen: "500 low-value cards", or the card's title. */
export function lineName(line: { count: number; description: string }): string {
  if (line.description !== PILE_NAME) return line.count > 1 ? `${line.count} x ${line.description}` : line.description;
  return line.count === 1 ? "1 low-value card" : `${line.count.toLocaleString("en-US")} low-value cards`;
}

/** A sale in the books, ready to correct. It gets an id of its own. */
export function draftOf(sale: ShowSale, cards: SaleCard[]): Draft {
  return {
    ...emptyDraft(),
    cards,
    total: typedPrice(sale.total_cents),
    payment: sale.payment_method,
    buyer: sale.buyer,
  };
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

export interface CheckedPrices {
  totalCents: number;
  /** What each card goes for: in a sale, tax included. */
  shares: number[];
  /** What is in the way of saving, or empty. */
  problem: string;
}

/** One price for several cards, each with a price of its own if one was typed. Without a total, those add up to it. */
export function checkPrices(total: string, cards: { price: string; weight: number }[], noTotal: string): CheckedPrices {
  const typed = parseDollarsToCents(total);
  const own = cards.map((card) => (card.price.trim() ? parseDollarsToCents(card.price) : undefined));
  const stop = (problem: string) => ({ totalCents: typed ?? 0, shares: [], problem });
  if (cards.length === 0) return stop("Add a card first.");
  if (typed === null || own.includes(null)) return stop("Type a price like 15 or 15.50.");
  const set = own.reduce<number>((sum, one) => sum + (one ?? 0), 0);
  const free = cards.filter((_, index) => own[index] === undefined);
  const totalCents = total.trim() || free.length ? typed : set;
  if (totalCents <= 0) return stop(noTotal);
  if (set > totalCents || (free.length === 0 && set !== totalCents)) {
    return { ...stop(`The cards add up to ${formatCents(set)}, not ${formatCents(totalCents)}.`), totalCents };
  }
  const rest = splitByWeight(
    totalCents - set,
    free.map((card) => card.weight),
  );
  let next = 0;
  return { totalCents, shares: own.map((one) => one ?? rest[next++]), problem: "" };
}

/** Works out what the buyer pays for each card. */
export function checkSale(draft: Draft): CheckedPrices {
  const cards = draft.cards.map((card) => ({ price: card.paid, weight: card.weight }));
  return checkPrices(draft.total, cards, "Type what the buyer pays.");
}

/** Sold for less than it cost, once the tax is out? */
export function isBelowCost(card: SaleCard, shareCents: number): boolean {
  return shareCents - taxInsideCents(shareCents) < card.cost_cents;
}

export function toSend(draft: Draft): SaleIn {
  const cards = draft.cards.map((card) => ({
    card_id: card.id,
    count: card.count,
    description: card.id === null && card.description !== PILE_NAME ? card.description : "",
    paid_cents: card.paid.trim() ? parseDollarsToCents(card.paid) : null,
  }));
  return {
    client_id: draft.id,
    payment_method: draft.payment,
    total_cents: checkSale(draft).totalCents,
    cards,
    buyer: draft.buyer.trim(),
  };
}

/** The cards that can't be added again: every one there is, is in one of these sales already. */
export function usedUp(drafts: Draft[]): number[] {
  const cards = drafts.flatMap((draft) => draft.cards);
  const ids = cards.flatMap((card) => card.id ?? []);
  return [...new Set(ids)].filter((id) => {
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
    if (kept?.showId === showId && Array.isArray(kept.draft?.cards) && Array.isArray(kept.waiting)) {
      // Kept before there was a box for the buyer.
      const whole = (draft: Draft) => ({ ...emptyDraft(), ...draft });
      const waiting = kept.waiting.map((sale) => ({ ...sale, draft: whole(sale.draft) }));
      return { ...kept, draft: whole(kept.draft), waiting };
    }
  } catch {
    // Storage blocked or holding junk.
  }
  return { showId, draft: emptyDraft(), waiting: [], hideCosts: false };
}
