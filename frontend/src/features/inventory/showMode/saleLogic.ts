/**
 * One buyer's sale at a show (#233): the cards, and one price for all of them. The sales tax is inside it or comes
 * on top, as the state of the show has it. The price is
 * split over the cards by what each is roughly worth, as services/show_prices.py does when it books the sale. Pure
 * functions in whole cents.
 */

import { showTax, type TaxRule } from "../../../lib/salesTax";
import { hasUsualFee } from "../../../lib/usualFees";
import { feeText, readSaleFee } from "../sale/saleLogic";
import type { CardRow } from "../cards/cardsApi";
import type { NamedPile } from "../lowValue/lowValueApi";
import { costOf } from "../lowValue/lowValueLogic";
import { formatCents, parseDollarsToCents } from "../purchase/purchaseLogic";
import type { SaleIn } from "./showModeApi";
import { newClientId, type ShowPayment, type ShowSale } from "./showModeLogic";

/** How many low-value cards there are, and what they cost together. */
export interface Pile {
  cards: number;
  /** Left out for someone who may not see costs (#582). */
  cost_cents?: number;
}

/** One line of the sale: a card, or `count` cards from a low-value pile (then without an `id`). */
export interface SaleCard extends Pick<CardRow, "consignment" | "lowest_price_cents"> {
  id: number | null;
  /** The pile with a name they come from. */
  pile?: Pick<NamedPile, "id" | "name" | "consignment"> | null;
  count: number;
  serial: string;
  description: string;
  listed: boolean;
  /** What it cost (all of them, from the pile), when this person may see that. */
  cost_cents?: number;
  /** How much it counts when one price is split. */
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
  /** What the card reader or app keeps, as typed. Null or left out: the usual fee. */
  fee?: string | null;
  /** Only if someone types it. */
  buyer: string;
}

/** What the server calls pile cards without a name of their own (services/card_shows.py). */
const PILE_NAME = "Low-value cards";

/** A card worth up to the first amount counts as the second. Above the last one it counts as its own price. */
const PRICE_RANGES = [
  [500, 300],
  [1500, 1000],
  [5000, 3000],
];

/** What a card counts for when nobody gave it a price and its cost isn't known here, and one low-value card then. */
const UNKNOWN_WORTH = 1000;
const LOW_VALUE_WORTH = 100;

export function emptyDraft(): Draft {
  return { id: newClientId(), cards: [], total: "", payment: "show_cash", handed: "", buyer: "" };
}

export function saleCard(card: CardRow, paidCents: number | null = null): SaleCard {
  const cost = card.cost_cents === undefined ? undefined : Math.floor(card.cost_cents / card.group_count);
  const worth = card.listed_price_cents || card.seen_sold_price_cents || (cost ?? UNKNOWN_WORTH);
  return {
    id: card.id,
    count: 1,
    serial: card.serial,
    description: card.description,
    listed: card.status === "listed",
    cost_cents: cost,
    weight: PRICE_RANGES.find(([highest]) => worth <= highest)?.[1] ?? worth,
    group_count: card.group_count,
    consignment: card.consignment,
    lowest_price_cents: card.lowest_price_cents,
    paid: typedPrice(paidCents),
  };
}

export const typedPrice = (cents: number | null) => (cents === null ? "" : (cents / 100).toFixed(2));

/** Cards from a low-value pile. `name` is for one that isn't in CARDLOT, if someone types it. */
export function pileCard(
  pile: Pile,
  count: number,
  name: string,
  paidCents: number | null = null,
  named: SaleCard["pile"] = null,
): SaleCard {
  const { cards, cost_cents: cost } = pile;
  const averageWeight = cards && cost !== undefined ? Math.floor((cost * count) / cards) : 0;
  return {
    id: null,
    pile: named,
    count,
    serial: "",
    description: name.trim() || named?.name || PILE_NAME,
    listed: false,
    cost_cents: cost === undefined ? undefined : costOf({ cards, cost_cents: cost }, Math.min(count, cards)),
    weight: cost === undefined ? LOW_VALUE_WORTH * count : averageWeight,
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
export function draftOf(sale: ShowSale, cards: SaleCard[], tax: TaxRule): Draft {
  const isOnTop = tax.shows_include_tax === false;
  return {
    ...emptyDraft(),
    cards,
    total: typedPrice(sale.total_cents - (isOnTop ? sale.tax_cents : 0)),
    payment: sale.payment_method,
    buyer: sale.buyer,
    fee: sale.fee_cents == null ? null : typedPrice(sale.fee_cents),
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
  /** What each card goes for, as typed: in a sale, with the tax still inside if it is. */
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
  if (free.length > 0 && set === totalCents) {
    return { ...stop("Nothing is left for the other cards. Lower a price, or raise the total."), totalCents };
  }
  const rest = splitByWeight(
    totalCents - set,
    free.map((card) => card.weight),
  );
  let next = 0;
  return { totalCents, shares: own.map((one) => one ?? rest[next++]), problem: "" };
}

/** The fee on the sale. Only a way to pay with a usual fee asks for one at a show. */
export function feeAtShow(draft: Draft, buyerPaysCents: number) {
  if (!hasUsualFee(draft.payment)) return { text: "", cents: null, problem: "" };
  const text = feeText(draft.payment, draft.fee ?? null, buyerPaysCents);
  const { cents, problem } = readSaleFee(draft.payment, text, buyerPaysCents);
  return { text, cents, problem: problem || (cents === null ? "Type the fee, or 0." : "") };
}

export interface CheckedSale extends CheckedPrices {
  /** What they hand over: `totalCents`, and the tax if it comes on top. */
  buyerPaysCents: number;
}

/** Works out what the buyer pays for each card, and in all. */
export function checkSale(draft: Draft, tax: TaxRule): CheckedSale {
  const cards = draft.cards.map((card) => ({ price: card.paid, weight: card.weight }));
  const prices = checkPrices(draft.total, cards, "Type what the buyer pays.");
  const { paysCents, problem } = showTax(tax, prices.totalCents);
  return {
    ...prices,
    problem: prices.problem || needsPrice(draft) || problem || feeAtShow(draft, paysCents).problem,
    buyerPaysCents: paysCents,
  };
}

/** Someone else's cards cost us nothing, so nothing says how much of one price is theirs. */
function needsPrice({ cards }: Draft): string {
  const open = cards.length > 1 && cards.find((card) => card.pile?.consignment && !card.paid.trim());
  return open ? `Type what the buyer pays for the cards from ${open.pile?.name}: they are someone else's.` : "";
}

/** Sold for less than it cost, once the tax is out? */
export function isBelowCost(card: SaleCard, shareCents: number, tax: TaxRule): boolean {
  return card.cost_cents !== undefined && showTax(tax, shareCents).priceCents < card.cost_cents;
}

export function toSend(draft: Draft, tax: TaxRule): SaleIn {
  const cards = draft.cards.map((card) => ({
    card_id: card.id,
    pile_id: card.pile?.id ?? null,
    count: card.count,
    description: card.id === null && card.description !== PILE_NAME ? card.description : "",
    paid_cents: card.paid.trim() ? parseDollarsToCents(card.paid) : null,
  }));
  const { totalCents, buyerPaysCents } = checkSale(draft, tax);
  return {
    client_id: draft.id,
    payment_method: draft.payment,
    total_cents: totalCents,
    fee_cents: feeAtShow(draft, buyerPaysCents).cents,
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
