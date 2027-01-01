/**
 * What a refund books (flowchart B5 B and C), worked out the same way as the server's services/problems.py so that it
 * can be shown before it is saved. A refund goes against 4000, 4110 for shipping and 2230 for its share of the
 * sales tax, out of the account the buyer paid into. Pure functions in whole cents.
 */

import { paymentName } from "../../../lib/moneyAccounts";
import { parseCards } from "../lowValue/lowValueLogic";
import { ACCOUNT_CARD_INVENTORY, PAYMENT_ACCOUNTS, parseDollarsToCents } from "../purchase/purchaseLogic";
import type { SaleRecord, SaleRecordItem, SaleRecordPileItem } from "./returnsApi";

export type RefundCase = "cancelled" | "coming_back" | "not_coming_back";

export const REFUND_CASES: { value: RefundCase; label: string }[] = [
  { value: "cancelled", label: "Cancelled before it shipped" },
  { value: "coming_back", label: "Refund, the card is coming back" },
  { value: "not_coming_back", label: "Refund, the buyer keeps it or it was lost in the mail" },
];

/** For a sale of only low-value cards, which say themselves how many came back. */
export const PILE_REFUND_CASES: { value: RefundCase; label: string }[] = [
  { value: "cancelled", label: "Cancelled before it shipped" },
  { value: "coming_back", label: "Refund, or cards that came back" },
];

const ACCOUNT_SALES = "4000 Sale of Goods";
const ACCOUNT_CONSIGNMENT_FEES = "4010 Consignment Fees Earned";
const ACCOUNT_OWED_TO_OWNERS = "2240 Owed to Consignors";
const ACCOUNT_SHIPPING_INCOME = "4110 eBay Shipping Income";
const ACCOUNT_SALES_TAX = "2230 Sales Tax";
const ACCOUNT_ADVERTISING = "6000 Advertising";
const ACCOUNT_COST_OF_GOODS = "5000 Cost of Goods Sold";
const FEE_ACCOUNTS: Partial<Record<SaleRecord["payment_method"], string>> = {
  paypal: "8201 PayPal fees",
  venmo: "6040 Merchant Fees",
};

export interface RefundInput {
  refundCase: RefundCase;
  /** The refund typed for each card, by sale item id. Empty means that card is not refunded. */
  amounts: Record<number, string>;
  /** The refund typed for low-value cards and how many came back, by pile item id. */
  pile: Record<number, { amount: string; back: string }>;
  shipping: string;
  feeReturned: string;
  disputeFee: string;
}

export interface PreviewLine {
  account: string;
  debitCents: number;
  creditCents: number;
}

export interface RefundPreview {
  refunds: { sale_item_id: number; amount_cents: number }[];
  pileRefunds: { pile_item_id: number; amount_cents: number; cards_back: number }[];
  shippingCents: number;
  taxCents: number;
  feeReturnedCents: number;
  disputeFeeCents: number;
  /** What the buyer gets back: price, shipping and tax. */
  buyerGetsCents: number;
  lines: PreviewLine[];
  /** What happens to the cards. */
  notes: string[];
  problems: string[];
  canSave: boolean;
}

export function openItems(sale: SaleRecord): SaleRecordItem[] {
  return sale.items.filter((item) => item.outcome === "sold");
}

/** Low-value cards that can still be refunded or come back. */
export function openPileItems(sale: SaleRecord): SaleRecordPileItem[] {
  return sale.pile_items.filter((item) => leftToRefund(item) > 0 || item.returned < item.count);
}

export function leftToRefund(item: { price_cents: number; refunded_cents: number }): number {
  return item.price_cents - item.refunded_cents;
}

/** What the next `cards` that come back cost when they were sold, rounded as the server does (`_pile_cost`). */
export function pileCostBack(item: SaleRecordPileItem, cards: number): number {
  const upTo = (count: number) => Math.floor((item.cost_cents * count) / item.count);
  return upTo(item.returned + cards) - upTo(item.returned);
}

/** What the tax was on: the price, and the shipping where the state taxes that. */
function taxedCents(sale: SaleRecord, field: "price_cents" | "refunded_cents"): number {
  const shipping = field === "price_cents" ? sale.shipping_cents : sale.shipping_refunded_cents;
  const items = [...sale.items, ...sale.pile_items].reduce((sum, item) => sum + item[field], 0);
  return items + (sale.shipping_taxed ? shipping : 0);
}

/** The share of `cents` for `part` out of `whole`. A leftover cent goes to the bigger part, as the server does. */
function shareOf(cents: number, part: number, whole: number): number {
  if (cents === 0 || whole === 0) return 0;
  const rest = whole - part;
  return part >= rest ? cents - Math.floor((cents * rest) / whole) : Math.floor((cents * part) / whole);
}

/** What the owner gives back of this refund, for someone else's card. Our fee gives back the rest. */
function fromOwner(item: SaleRecordItem | SaleRecordPileItem, refundCents: number): number {
  const upTo = (refunded: number) => shareOf(item.owner_share_cents, refunded, item.price_cents);
  return upTo(item.refunded_cents + refundCents) - upTo(item.refunded_cents);
}

/** What changes in what we still owe the owner for cards that aren't back, once the buyer has all their money back. */
function stillOwedForPile(item: SaleRecordPileItem, cardsBack: number): number {
  const owedFor = (cards: number) => Math.floor((item.owner_share_cents * cards) / item.count);
  const left = item.count - item.returned;
  return owedFor(left - cardsBack) - (leftToRefund(item) === 0 ? owedFor(left) : 0);
}

/** The part of the sale's tax that belongs to what is refunded of the taxed amount. */
export function taxShareCents(sale: SaleRecord, refundedCents: number): number {
  return shareOf(sale.tax_cents, refundedCents, taxedCents(sale, "price_cents"));
}

export function buildRefundPreview(sale: SaleRecord, input: RefundInput): RefundPreview {
  const problems: string[] = [];
  const cancelled = input.refundCase === "cancelled";
  const items = openItems(sale);
  const pileItems = openPileItems(sale);
  const shippingLeft = sale.shipping_cents - sale.shipping_refunded_cents;
  const read = (text: string, name: string) => {
    const cents = parseDollarsToCents(text);
    if (cents === null) problems.push(`${name} is not a dollar amount.`);
    return cents ?? 0;
  };

  if (cancelled && items.length + pileItems.length === 0) problems.push("No card in this sale is left to cancel.");

  const amountOf = (item: SaleRecordItem) => {
    if (cancelled) return leftToRefund(item);
    const cents = read(input.amounts[item.id] ?? "", `The refund on ${item.serial}`);
    if (cents > leftToRefund(item))
      problems.push(`The refund on ${item.serial} is more than what is left of its price.`);
    return cents;
  };
  const refunds = items
    .map((item) => ({ sale_item_id: item.id, amount_cents: amountOf(item) }))
    .filter((refund) => refund.amount_cents > 0);
  const pileRefunds = pileItems
    .map((item) => {
      const left = item.count - item.returned;
      if (cancelled) return { pile_item_id: item.id, amount_cents: leftToRefund(item), cards_back: left };
      const { amount, back } = input.pile[item.id] ?? { amount: "", back: "" };
      const cents = read(amount, `The refund on ${item.description}`);
      if (cents > leftToRefund(item))
        problems.push(`The refund on ${item.description} is more than what is left of its price.`);
      const cardsBack = back.trim() === "" || back.trim() === "0" ? 0 : parseCards(back);
      if (cardsBack === null) problems.push("Type how many low-value cards came back as a whole number.");
      else if (cardsBack > left) problems.push(`Only ${left} of ${item.description} can still come back.`);
      return { pile_item_id: item.id, amount_cents: cents, cards_back: cardsBack ?? 0 };
    })
    .filter((refund) => refund.amount_cents + refund.cards_back > 0);
  const shippingCents = cancelled ? shippingLeft : read(input.shipping, "The shipping refund");
  if (shippingCents > shippingLeft) problems.push("The shipping refund is more than what is left of the shipping.");
  const withFees = sale.has_fees && !cancelled;
  const feeReturnedCents = withFees ? read(input.feeReturned, "The fee returned") : 0;
  const disputeFeeCents = withFees ? read(input.disputeFee, "The dispute fee") : 0;

  const priceCents = [...refunds, ...pileRefunds].reduce((sum, refund) => sum + refund.amount_cents, 0);
  const cardsBack = pileRefunds.reduce((sum, refund) => sum + refund.cards_back, 0);
  if (!cancelled && problems.length === 0 && priceCents + shippingCents + cardsBack === 0)
    problems.push("Enter what was refunded.");
  const refundedBefore = taxedCents(sale, "refunded_cents");
  const taxedNow = priceCents + (sale.shipping_taxed ? shippingCents : 0);
  const taxCents = taxShareCents(sale, refundedBefore + taxedNow) - taxShareCents(sale, refundedBefore);
  const buyerGetsCents = priceCents + shippingCents + taxCents;
  const pileCents = pileRefunds.reduce((sum, refund) => {
    const item = pileItems.find((each) => each.id === refund.pile_item_id)!;
    return sum + pileCostBack(item, refund.cards_back);
  }, 0);
  const costCents = pileCents + (cancelled ? items.reduce((sum, item) => sum + item.cost_cents, 0) : 0);

  const paidInto = sale.payment_method === "ebay" ? "eBay" : paymentName(sale.payment_method, PAYMENT_ACCOUNTS);
  const feeAccount = FEE_ACCOUNTS[sale.payment_method] ?? "";
  const consigned = [
    ...refunds.map((refund) => ({ item: items.find((each) => each.id === refund.sale_item_id)!, refund })),
    ...pileRefunds.map((refund) => ({ item: pileItems.find((each) => each.id === refund.pile_item_id)!, refund })),
  ].filter(({ item }) => item.owner_share_cents > 0);
  const consignedCents = consigned.reduce((sum, { refund }) => sum + refund.amount_cents, 0);
  const ownerCents = consigned.reduce((sum, { item, refund }) => sum + fromOwner(item, refund.amount_cents), 0);
  // The card is gone and its owner still gets their whole part: our loss.
  const stillOwedCents = consigned.reduce((sum, { item, refund }) => {
    if (refund.amount_cents < leftToRefund(item)) return sum;
    if ("cards_back" in refund) return sum + stillOwedForPile(item as SaleRecordPileItem, refund.cards_back);
    return sum + (input.refundCase === "not_coming_back" ? item.owner_share_cents : 0);
  }, 0);
  const lines = [
    debit(ACCOUNT_SALES, priceCents - consignedCents),
    debit(ACCOUNT_OWED_TO_OWNERS, ownerCents),
    debit(ACCOUNT_CONSIGNMENT_FEES, consignedCents - ownerCents),
    debit(ACCOUNT_COST_OF_GOODS, Math.max(stillOwedCents, 0)),
    credit(ACCOUNT_OWED_TO_OWNERS, Math.max(stillOwedCents, 0)),
    debit(ACCOUNT_OWED_TO_OWNERS, Math.max(-stillOwedCents, 0)),
    credit(ACCOUNT_COST_OF_GOODS, Math.max(-stillOwedCents, 0)),
    debit(ACCOUNT_SHIPPING_INCOME, shippingCents),
    debit(ACCOUNT_SALES_TAX, taxCents),
    credit(paidInto, buyerGetsCents),
    debit(paidInto, feeReturnedCents),
    credit(feeAccount, feeReturnedCents),
    debit(feeAccount, disputeFeeCents),
    credit(paidInto, disputeFeeCents),
    debit(ACCOUNT_CARD_INVENTORY, costCents),
    credit(ACCOUNT_COST_OF_GOODS, costCents),
  ].filter((line) => line.debitCents + line.creditCents > 0);

  const notes = items.flatMap((item) => {
    const amount = refunds.find((refund) => refund.sale_item_id === item.id)?.amount_cents ?? 0;
    if (cancelled) return [`${item.serial} goes back in stock, on Hold.`];
    if (amount === 0) return [];
    if (amount < leftToRefund(item)) return [`${item.serial} is refunded in part, so it stays sold.`];
    return [
      input.refundCase === "coming_back"
        ? `${item.serial} waits here until you mark it as back.`
        : item.owner_share_cents > 0
          ? `${item.serial} becomes Lost / gone, and you still owe its owner their part.`
          : `${item.serial} becomes Lost / gone, and its cost stays in ${ACCOUNT_COST_OF_GOODS}.`,
    ];
  });
  if (cardsBack > 0)
    notes.push(`${cardsBack.toLocaleString("en-US")} low-value cards go back in the pile, with their cost.`);
  return {
    refunds,
    pileRefunds,
    shippingCents,
    taxCents,
    feeReturnedCents,
    disputeFeeCents,
    buyerGetsCents,
    lines,
    notes,
    problems,
    canSave: problems.length === 0,
  };
}

/** The cost that leaves with one written-off card: from a group, one card's share (`cost_per_card_cents`). */
export function writeOffCostCents(card: { cost_cents: number; group_count: number }): number {
  return Math.floor(card.cost_cents / card.group_count);
}

/** Whether a card can be written off or given away together with others, as the server checks it. */
export function canWriteOff(card: { status: string; cost_cents?: number }): boolean {
  return (card.status === "hold" || card.status === "listed") && (card.cost_cents ?? 0) > 0;
}

export function writeOffLines(costCents: number, givenAway = false): PreviewLine[] {
  return [
    debit(givenAway ? ACCOUNT_ADVERTISING : ACCOUNT_COST_OF_GOODS, costCents),
    credit(ACCOUNT_CARD_INVENTORY, costCents),
  ];
}

function debit(account: string, cents: number): PreviewLine {
  return { account, debitCents: cents, creditCents: 0 };
}

function credit(account: string, cents: number): PreviewLine {
  return { account, debitCents: 0, creditCents: cents };
}
