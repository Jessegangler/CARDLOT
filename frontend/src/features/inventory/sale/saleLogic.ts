/**
 * Direct sale rules (flowchart B4 A: a buyer agrees in a DM). Michigan buyer: 6% of the card prices, added on top;
 * shipping on its own line is never taxed; other states: no tax (B4 C). The invoice shows price, shipping and tax
 * as separate lines. Once paid, the server books: debit what was paid into, credit 4000 per card, 4110 shipping,
 * 2230 tax, and moves each card's cost to 5000. Pure functions in whole cents.
 */

import type { CardRow } from "../cards/cardsApi";
import { parseCards } from "../lowValue/lowValueLogic";
import { formatCents, parseDollarsToCents } from "../purchase/purchaseLogic";

export type SalePayment = "show_cash" | "paypal" | "venmo" | "zelle";
export const SALE_PAYMENT_LABELS: Record<SalePayment, string> = {
  show_cash: "Cash, in person",
  paypal: "PayPal",
  venmo: "Venmo business",
  zelle: "Zelle",
};

export interface SaleCard extends Pick<CardRow, "consignment" | "lowest_price_cents"> {
  cardId: number;
  serial: string;
  description: string;
  price: string;
  /** What it cost us, per card, shown next to it; never on the invoice. */
  costCents?: number;
}

const SELLABLE = new Set(["hold", "listed"]);

/** A card as the sale starts it: its asking price as the price to start from (#272). */
export function saleCardOf(card: CardRow): SaleCard {
  return {
    cardId: card.id,
    serial: card.serial,
    description: card.description,
    price: card.listed_price_cents ? formatCents(card.listed_price_cents).replace("$", "") : "",
    costCents: Math.floor(card.cost_cents / Math.max(card.group_count, 1)),
    consignment: card.consignment,
    lowest_price_cents: card.lowest_price_cents,
  };
}

/** The ticked cards that can be sold, and the serials of those that can't (sold, at the grader, lost). */
export function sellableCards(cards: CardRow[]): { cards: SaleCard[]; leftOut: string[] } {
  return {
    cards: cards.filter((card) => SELLABLE.has(card.status)).map(saleCardOf),
    leftOut: cards.filter((card) => !SELLABLE.has(card.status)).map((card) => card.serial),
  };
}

/** Low-value cards sold by count, with one price for all of them. */
export interface PileCards {
  count: string;
  price: string;
  description: string;
}

export const PILE_NAME = "Low-value cards";

export interface SaleInput {
  buyerName: string;
  buyerState: string;
  cards: SaleCard[];
  fromPile?: PileCards | null;
  shipping: string;
}

export interface InvoiceLine {
  label: string;
  cents: number;
}

export interface SalePreview {
  invoice: InvoiceLine[];
  cardsCents: number;
  shippingCents: number;
  taxCents: number;
  totalCents: number;
  problems: string[];
  canSave: boolean;
}

/** 6% half up, the same as the server's `michigan_sales_tax_cents`, on the card prices only. */
export function saleTaxCents(cardsCents: number, buyerState: string): number {
  if (buyerState.trim().toUpperCase() !== "MI") return 0;
  return Math.floor((cardsCents * 6 + 50) / 100);
}

export function buildSalePreview(input: SaleInput): SalePreview {
  const problems: string[] = [];
  const state = input.buyerState.trim().toUpperCase();
  if (input.buyerName.trim() === "") problems.push("Enter the buyer's name.");
  if (!/^[A-Z]{2}$/.test(state)) problems.push("Enter the buyer's state as two letters, like MI.");
  if (input.cards.length === 0 && !input.fromPile) problems.push("Add at least one card.");
  const invoice: InvoiceLine[] = [];
  let cardsCents = 0;
  for (const card of input.cards) {
    const price = parseDollarsToCents(card.price);
    if (price === null || price <= 0) {
      problems.push(`${card.serial} needs a price.`);
      continue;
    }
    cardsCents += price;
    invoice.push({ label: card.description, cents: price });
  }
  if (input.fromPile) {
    const { count, price, description } = input.fromPile;
    const cards = parseCards(count);
    const cents = parseDollarsToCents(price);
    if (cards === null) problems.push("Say how many low-value cards were sold.");
    if (cents === null || cents <= 0) problems.push("The low-value cards need a price.");
    if (cards !== null && cents) {
      cardsCents += cents;
      invoice.push({ label: `${cards.toLocaleString("en-US")} × ${description.trim() || PILE_NAME}`, cents });
    }
  }
  const shipping = parseDollarsToCents(input.shipping);
  if (shipping === null) problems.push("Shipping is not a dollar amount.");
  const shippingCents = shipping ?? 0;
  const taxCents = saleTaxCents(cardsCents, state);
  if (shippingCents > 0) invoice.push({ label: "Shipping", cents: shippingCents });
  if (taxCents > 0) invoice.push({ label: `Michigan sales tax (6% of ${formatCents(cardsCents)})`, cents: taxCents });
  return {
    invoice,
    cardsCents,
    shippingCents,
    taxCents,
    totalCents: cardsCents + shippingCents + taxCents,
    problems,
    canSave: problems.length === 0,
  };
}
