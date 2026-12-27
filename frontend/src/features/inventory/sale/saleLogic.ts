/**
 * Direct sale rules (flowchart B4 A: a buyer agrees in a DM). The sales tax of the buyer's
 * state comes on top, if we collect there (#431). The invoice shows price, shipping and tax
 * as separate lines. Once paid, the server books: debit what was paid into, credit 4000 per card, 4110 shipping,
 * 2230 tax, and moves each card's cost to 5000. Pure functions in whole cents.
 */

import { isPlace, placeOf, type PlaceChannel } from "../../../lib/places";
import { directTax, NO_TAX, type TaxRule } from "../../../lib/salesTax";
import { accountsToBePaidInto, paymentName, type AccountPayment } from "../../../lib/moneyAccounts";
import { hasUsualFee, usualFeeCents } from "../../../lib/usualFees";
import type { CardRow } from "../cards/cardsApi";
import { feeCents as consignmentFee } from "../consignment/consignmentLogic";
import type { NamedPile } from "../lowValue/lowValueApi";
import { amountText, parseCards } from "../lowValue/lowValueLogic";
import { formatCents, parseDollarsToCents } from "../purchase/purchaseLogic";

type NamedSalePayment = "show_cash" | "paypal" | "venmo" | "zelle";
export type SalePayment = NamedSalePayment | AccountPayment;
export const SALE_PAYMENT_LABELS: Record<NamedSalePayment, string> = {
  show_cash: "Cash, in person",
  paypal: "PayPal",
  venmo: "Venmo business",
  zelle: "Zelle",
};

/** Every way a buyer can pay, with its words. */
export const waysToBePaid = (): [SalePayment, string][] =>
  [...(Object.keys(SALE_PAYMENT_LABELS) as NamedSalePayment[]), ...accountsToBePaidInto()].map((payment) => [
    payment,
    paymentName(payment, SALE_PAYMENT_LABELS),
  ]);

/** How a sale in "Sell to a buyer" is paid: to us, or at one of the business's own places to sell (#493). */
export type SoldThrough = SalePayment | PlaceChannel;

/** What the buyer's state asks us to collect. Nothing where the place collects the sales tax itself. */
export const taxThrough = (through: SoldThrough, tax: TaxRule | null): TaxRule | null =>
  tax && placeOf(through)?.collects_tax ? { ...NO_TAX, state: tax.state } : tax;

/** A PayPal or Venmo fee can be added later (`FeesToAdd`). Any other is typed with the sale. */
export const mayWaitForFee = (payment: SoldThrough) => payment === "paypal" || payment === "venmo";

/** PayPal, Venmo, a place of our own and every way to pay with a usual fee keep one; cash and Zelle don't. */
export const keepsFee = (payment: SoldThrough) => mayWaitForFee(payment) || hasUsualFee(payment);

/** What the fee box shows: what was typed, or else the usual fee. `typed` is null until someone types in it. */
export function feeText(payment: SoldThrough, typed: string | null, totalCents: number): string {
  if (typed !== null) return typed;
  const usual = usualFeeCents(payment, totalCents);
  return usual === null ? "" : (usual / 100).toFixed(2);
}

export interface SaleCard extends Pick<CardRow, "consignment" | "lowest_price_cents"> {
  cardId: number;
  serial: string;
  description: string;
  price: string;
  /** What it cost us, per card, shown next to it; never on the invoice. */
  costCents?: number;
  hasPhoto?: boolean;
}

const SELLABLE = new Set(["hold", "listed"]);

/** A card as the sale starts it: its asking price as the price to start from (#272). */
export function saleCardOf(card: CardRow): SaleCard {
  return {
    cardId: card.id,
    serial: card.serial,
    description: card.description,
    price: card.listed_price_cents ? formatCents(card.listed_price_cents).replace("$", "") : "",
    costCents: card.cost_cents === undefined ? undefined : Math.floor(card.cost_cents / Math.max(card.group_count, 1)),
    consignment: card.consignment,
    lowest_price_cents: card.lowest_price_cents,
    hasPhoto: card.has_front_photo,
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
  /** A pile with a name (#481). Left out or null: the low-value cards without one. */
  pileId?: number | null;
}

/** Another count or pile. A pile with an asking price fills in the price, which can still be changed after. */
export function fromPileOf(sold: PileCards, count: string, pile: NamedPile | null): PileCards {
  const cards = parseCards(count);
  const isOther = (sold.pileId ?? null) !== (pile?.id ?? null);
  const asking = pile?.asking_price_cents && cards ? amountText(pile.asking_price_cents * cards) : null;
  return {
    count,
    price: asking ?? (isOther ? "" : sold.price),
    description: isOther ? (pile?.name ?? "") : sold.description,
    pileId: pile?.id ?? null,
  };
}

export const PILE_NAME = "Low-value cards";

export interface SaleInput {
  buyerName: string;
  buyerState: string;
  cards: SaleCard[];
  fromPile?: PileCards | null;
  shipping: string;
  /** The buyer's state on the day of the sale. Null while the server hasn't said: then it can't be saved yet. */
  tax: TaxRule | null;
}

export interface InvoiceLine {
  label: string;
  cents: number;
}

export type SaleStep = "buyer" | "cards" | "prices";

export interface SalePreview {
  /** What is missing, by the step it belongs to; `problems` has them all. */
  missing: Record<SaleStep, string[]>;
  invoice: InvoiceLine[];
  cardsCents: number;
  shippingCents: number;
  taxCents: number;
  totalCents: number;
  problems: string[];
  canSave: boolean;
}

export function buildSalePreview(input: SaleInput): SalePreview {
  const missing: SalePreview["missing"] = { buyer: [], cards: [], prices: [] };
  const state = input.buyerState.trim().toUpperCase();
  if (input.buyerName.trim() === "") missing.buyer.push("Enter the buyer's name.");
  if (!/^[A-Z]{2}$/.test(state)) missing.buyer.push("Enter the buyer's state as two letters.");
  if (input.cards.length === 0 && !input.fromPile) missing.cards.push("Add at least one card.");
  const invoice: InvoiceLine[] = [];
  let cardsCents = 0;
  for (const card of input.cards) {
    const price = parseDollarsToCents(card.price);
    if (price === null || price <= 0) {
      missing.prices.push(`${card.serial} needs a price.`);
      continue;
    }
    cardsCents += price;
    invoice.push({ label: card.description, cents: price });
  }
  if (input.fromPile) {
    const { count, price, description } = input.fromPile;
    const cards = parseCards(count);
    const cents = parseDollarsToCents(price);
    if (cards === null) missing.cards.push("Say how many low-value cards were sold.");
    if (cents === null || cents <= 0) missing.prices.push("The low-value cards need a price.");
    if (cards !== null && cents) {
      cardsCents += cents;
      invoice.push({ label: `${cards.toLocaleString("en-US")} × ${description.trim() || PILE_NAME}`, cents });
    }
  }
  const shipping = parseDollarsToCents(input.shipping);
  if (shipping === null) missing.prices.push("Shipping is not a dollar amount.");
  const shippingCents = shipping ?? 0;
  const taxed = input.tax && directTax(input.tax, cardsCents, shippingCents);
  if (!taxed) missing.prices.push("Waiting for the sales tax.");
  else if (taxed.problem) missing.prices.push(taxed.problem);
  const taxCents = taxed?.taxCents ?? 0;
  if (shippingCents > 0) invoice.push({ label: "Shipping", cents: shippingCents });
  if (input.tax && taxed && taxCents > 0) {
    const label = `${input.tax.state} sales tax (${input.tax.percent}% of ${formatCents(taxed.taxableCents)})`;
    invoice.push({ label, cents: taxCents });
  }
  const problems = [...missing.buyer, ...missing.cards, ...missing.prices];
  return {
    missing,
    invoice,
    cardsCents,
    shippingCents,
    taxCents,
    totalCents: cardsCents + shippingCents + taxCents,
    problems,
    canSave: problems.length === 0,
  };
}

export interface SaleProfit {
  /** What we keep: after what the cards cost, a card owner's part and the fee, before shipping. */
  profitCents: number;
  /** Null when it isn't entered, and then the profit is before fees. */
  feeCents: number | null;
  feeProblem: string;
}

/** Ours only: never on the invoice. `pileCostCents` is what the low-value cards in the sale cost us on average, or what
 * their owner gets when they are someone else's. */
export function saleProfit(
  input: SaleInput,
  payment: SoldThrough,
  feeTyped: string,
  totalCents: number,
  pileCostCents: number,
): SaleProfit {
  let profitCents = 0;
  for (const card of input.cards) {
    const price = parseDollarsToCents(card.price) ?? 0;
    const ours = card.consignment?.direction === "in" ? consignmentFee(card.consignment, price) : null;
    profitCents += ours ?? price - (card.costCents ?? 0);
  }
  if (input.fromPile) profitCents += (parseDollarsToCents(input.fromPile.price) ?? 0) - pileCostCents;
  const { cents: feeCents, problem: feeProblem } = readSaleFee(payment, feeTyped, totalCents);
  return { profitCents: profitCents - (feeCents ?? 0), feeCents, feeProblem };
}

/** The fee as it is in the box. Empty is fine where it can be added later. */
export function readSaleFee(payment: SoldThrough, typed: string, totalCents: number) {
  if (!keepsFee(payment)) return { cents: null, problem: "" };
  if (typed.trim() === "") return { cents: null, problem: mayWaitForFee(payment) ? "" : "Type the fee, or 0." };
  const cents = parseDollarsToCents(typed);
  if (cents === null) return { cents: null, problem: "The fee is not a dollar amount." };
  if (cents > totalCents) return { cents: null, problem: "The fee can't be more than the buyer pays." };
  return { cents, problem: "" };
}

/** The invoice as text, to paste in a DM. */
export function invoiceText(input: SaleInput, preview: SalePreview, payment: SoldThrough, seller: string): string {
  return [
    `${seller}, invoice for ${input.buyerName.trim()}`,
    "",
    ...preview.invoice.map((line) => `${line.label}: ${formatCents(line.cents)}`),
    `Total: ${formatCents(preview.totalCents)}`,
    "",
    howToPay(payment),
  ].join("\n");
}

export function howToPay(payment: SoldThrough): string {
  if (isPlace(payment)) return `Paid at ${placeOf(payment)?.name}.`;
  return payment === "show_cash"
    ? "Paid in cash."
    : `Pay with ${paymentName(payment, SALE_PAYMENT_LABELS)}, using the business payment link only.`;
}
