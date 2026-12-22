/**
 * What a refund books (flowchart B5 B and C), worked out the same way as the server's services/problems.py so that it
 * can be shown before it is saved. A refund goes against 4000, 4110 for shipping and 2230 for its share of the Michigan
 * tax, out of the account the buyer paid into. Pure functions in whole cents.
 */

import { ACCOUNT_CARD_INVENTORY, PAYMENT_ACCOUNTS, parseDollarsToCents } from "../purchase/purchaseLogic";
import type { SaleRecord, SaleRecordItem } from "./returnsApi";

export type RefundCase = "cancelled" | "coming_back" | "not_coming_back";

export const REFUND_CASES: { value: RefundCase; label: string }[] = [
  { value: "cancelled", label: "Cancelled before it shipped" },
  { value: "coming_back", label: "Refund, the card is coming back" },
  { value: "not_coming_back", label: "Refund, the buyer keeps it or it was lost in the mail" },
];

const ACCOUNT_SALES = "4000 Sale of Goods";
const ACCOUNT_SHIPPING_INCOME = "4110 eBay Shipping Income";
const ACCOUNT_SALES_TAX = "2230 Sales Tax";
const ACCOUNT_COST_OF_GOODS = "5000 Cost of Goods Sold";
const FEE_ACCOUNTS: Partial<Record<SaleRecord["payment_method"], string>> = {
  paypal: "8201 PayPal fees",
  venmo: "6040 Merchant Fees",
};

export interface RefundInput {
  refundCase: RefundCase;
  /** The refund typed for each card, by sale item id. Empty means that card is not refunded. */
  amounts: Record<number, string>;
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

export function leftToRefund(item: SaleRecordItem): number {
  return item.price_cents - item.refunded_cents;
}

/** The part of the sale's tax that belongs to the refunded price. A leftover cent goes to the bigger part. */
export function taxShareCents(sale: SaleRecord, refundedCents: number): number {
  const total = sale.items.reduce((sum, item) => sum + item.price_cents, 0);
  if (sale.tax_cents === 0 || total === 0) return 0;
  const kept = total - refundedCents;
  const refundedShare = Math.floor((sale.tax_cents * refundedCents) / total);
  const keptShare = Math.floor((sale.tax_cents * kept) / total);
  return refundedCents >= kept ? sale.tax_cents - keptShare : refundedShare;
}

export function buildRefundPreview(sale: SaleRecord, input: RefundInput): RefundPreview {
  const problems: string[] = [];
  const cancelled = input.refundCase === "cancelled";
  const items = openItems(sale);
  const shippingLeft = sale.shipping_cents - sale.shipping_refunded_cents;
  const read = (text: string, name: string) => {
    const cents = parseDollarsToCents(text);
    if (cents === null) problems.push(`${name} is not a dollar amount.`);
    return cents ?? 0;
  };

  if (cancelled && items.length === 0) problems.push("No card in this sale is left to cancel.");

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
  const shippingCents = cancelled ? shippingLeft : read(input.shipping, "The shipping refund");
  if (shippingCents > shippingLeft) problems.push("The shipping refund is more than what is left of the shipping.");
  const withFees = sale.has_fees && !cancelled;
  const feeReturnedCents = withFees ? read(input.feeReturned, "The fee returned") : 0;
  const disputeFeeCents = withFees ? read(input.disputeFee, "The dispute fee") : 0;

  const priceCents = refunds.reduce((sum, refund) => sum + refund.amount_cents, 0);
  if (!cancelled && problems.length === 0 && priceCents + shippingCents === 0)
    problems.push("Enter what was refunded.");
  const refundedBefore = sale.items.reduce((sum, item) => sum + item.refunded_cents, 0);
  const taxCents = taxShareCents(sale, refundedBefore + priceCents) - taxShareCents(sale, refundedBefore);
  const buyerGetsCents = priceCents + shippingCents + taxCents;
  const costCents = cancelled ? items.reduce((sum, item) => sum + item.cost_cents, 0) : 0;

  const paidInto = sale.payment_method === "ebay" ? "eBay" : PAYMENT_ACCOUNTS[sale.payment_method];
  const feeAccount = FEE_ACCOUNTS[sale.payment_method] ?? "";
  const lines = [
    debit(ACCOUNT_SALES, priceCents),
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
        : `${item.serial} becomes Lost / gone, and its cost stays in ${ACCOUNT_COST_OF_GOODS}.`,
    ];
  });
  return {
    refunds,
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

export function writeOffLines(costCents: number): PreviewLine[] {
  return [debit(ACCOUNT_COST_OF_GOODS, costCents), credit(ACCOUNT_CARD_INVENTORY, costCents)];
}

function debit(account: string, cents: number): PreviewLine {
  return { account, debitCents: cents, creditCents: 0 };
}

function credit(account: string, cents: number): PreviewLine {
  return { account, debitCents: 0, creditCents: cents };
}
