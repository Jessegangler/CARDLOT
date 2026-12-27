/**
 * Trade rules (flowchart page B1, section D, and #271). A trade is a sale of our cards and a purchase of theirs.
 * Our cards go out at what they counted for; new cards come in at that, plus the cash we pay or less the cash they pay.
 * The app books one entry: credit 4000 and the sales tax that is inside what our cards counted for, move each card's
 * cost 1290 -> 5000, debit 1290 for the new cards, and the cash. As record_trade on the server. Whole cents.
 */

import { collectsSalesTax, tradeTax, type TaxRule } from "../../../lib/salesTax";
import { paymentName } from "../../../lib/moneyAccounts";
import type { CardRow } from "../cards/cardsApi";
import { splitByWeight } from "../showMode/saleLogic";
import {
  ACCOUNT_CARD_INVENTORY,
  formatCents,
  parseCount,
  parseDollarsToCents,
  type JournalLinePreview,
  PAYMENT_ACCOUNTS,
  type PaymentMethod,
  type PurchaseCardInput,
} from "../purchase/purchaseLogic";

export const ACCOUNT_SALE_OF_GOODS = "4000 Sale of Goods";
export const ACCOUNT_COST_OF_GOODS = "5000 Cost of Goods Sold";
export const ACCOUNT_SALES_TAX = "2230 Sales Tax";

/** Who pays the cash on top. */
export type CashDirection = "none" | "we_pay" | "they_pay";

export interface TradedCardInput {
  card: Pick<CardRow, "id" | "serial" | "description" | "cost_cents" | "group_count" | "listed_price_cents">;
  /** What it counted for in the trade, as typed. */
  credit: string;
}

export interface TradeInput {
  cardsOut: TradedCardInput[];
  cardsIn: PurchaseCardInput[];
  direction: CashDirection;
  /** The cash on top, as typed. It stays when the direction changes. */
  cash: string;
  cashMethod: PaymentMethod;
  /** A store or dealer that sells our cards on pays no sales tax. Null: not chosen yet. */
  toReseller: boolean | null;
}

export interface TradePreview {
  lines: JournalLinePreview[];
  creditTotalCents: number;
  newCardsTotalCents: number;
  taxCents: number;
  /** What our cards bring in after tax, minus what they cost. */
  profitCents: number;
  problems: string[];
  canSave: boolean;
}

/** What leaves inventory: one card out of a group takes its even share (backend cards.py `cost_per_card_cents`). */
export function costLeavingCents({ cost_cents, group_count }: TradedCardInput["card"]): number {
  if (cost_cents === undefined) return 0; // a trade needs "buy", and that needs seeing costs
  return group_count > 1 ? Math.floor(cost_cents / group_count) : cost_cents;
}

/** The cash on top as whole cents: above zero when we pay it, below zero when they do. Null when it isn't an amount. */
export function cashOnTopCents({ direction, cash }: Pick<TradeInput, "direction" | "cash">): number | null {
  if (direction === "none") return 0;
  const cents = parseDollarsToCents(cash);
  if (cents === null || cents <= 0) return null;
  return direction === "we_pay" ? cents : -cents;
}

/** One new card is worth everything we gave less what they paid, so its value needs no typing. Several need their own. */
export function withKnownValue(trade: Pick<TradeInput, "cardsOut" | "cardsIn" | "direction" | "cash">) {
  const { cardsOut, cardsIn } = trade;
  if (cardsIn.length !== 1 || cardsIn[0].price.trim()) return cardsIn;
  const credits = cardsOut.map(({ credit }) => parseDollarsToCents(credit) ?? 0);
  const total = credits.reduce((sum, cents) => sum + cents, cashOnTopCents(trade) ?? 0);
  return total > 0 ? [{ ...cardsIn[0], price: (total / 100).toFixed(2) }] : cardsIn;
}

/** `tax` is null while the server hasn't said what it is: then it can't be saved yet. */
export function buildTradePreview(input: TradeInput, tax: TaxRule | null): TradePreview {
  const problems: string[] = [];
  const lines: JournalLinePreview[] = [];
  const cash = cashOnTopCents(input);
  if (cash === null) problems.push("Type the cash on top, or choose No cash.");
  if (input.toReseller === null) problems.push("Say who you traded with: a collector, or a store or dealer.");

  if (input.cardsOut.length === 0) problems.push("Add at least one of our cards going out.");
  const out = input.cardsOut.map(({ card, credit }) => ({ card, credit: parseDollarsToCents(credit) ?? 0 }));
  for (const { card, credit } of out) if (credit <= 0) problems.push(`${card.serial} needs what it counts for.`);
  const creditTotalCents = out.reduce((sum, { credit }) => sum + Math.max(credit, 0), 0);
  if (tax === null) problems.push("Waiting for the sales tax.");
  const taxed = tax === null || input.toReseller ? null : tradeTax(tax, creditTotalCents, Math.max(-(cash ?? 0), 0));
  if (taxed?.problem) problems.push(taxed.problem);
  const taxCents = taxed?.taxCents ?? 0;
  const prices = splitByWeight(
    creditTotalCents - taxCents,
    out.map(({ credit }) => Math.max(credit, 0)),
  );
  let profitCents = creditTotalCents - taxCents;
  out.forEach(({ card }, index) => {
    const cost = costLeavingCents(card);
    const memo = `${card.serial}, its cost`;
    profitCents -= cost;
    lines.push(
      { account: ACCOUNT_SALE_OF_GOODS, memo: card.serial, debitCents: 0, creditCents: prices[index] },
      { account: ACCOUNT_COST_OF_GOODS, memo, debitCents: cost, creditCents: 0 },
      { account: ACCOUNT_CARD_INVENTORY, memo, debitCents: 0, creditCents: cost },
    );
  });

  let newCardsTotalCents = 0;
  if (input.cardsIn.length === 0) problems.push("Add at least one new card coming in.");
  input.cardsIn.forEach((card, index) => {
    const position = `New card ${index + 1}`;
    const price = parseDollarsToCents(card.price);
    const count = parseCount(card.count);
    if (card.description.trim() === "") problems.push(`${position} needs a name.`);
    if (count === null) problems.push(`${position} needs a count of 1 or more.`);
    if (price === null || price <= 0) {
      problems.push(`${position} needs its value.`);
      return;
    }
    newCardsTotalCents += price;
    const name = card.description.trim() || position;
    lines.push({
      account: ACCOUNT_CARD_INVENTORY,
      memo: count && count > 1 ? `${name} (group of ${count})` : name,
      debitCents: price,
      creditCents: 0,
    });
  });

  if (cash) {
    lines.push({
      account: paymentName(input.cashMethod, PAYMENT_ACCOUNTS),
      memo: cash > 0 ? "Cash we pay them" : "Cash they pay us",
      debitCents: Math.max(-cash, 0),
      creditCents: Math.max(cash, 0),
    });
  }
  if (taxCents > 0) {
    lines.push({ account: ACCOUNT_SALES_TAX, memo: "Inside the trade value", debitCents: 0, creditCents: taxCents });
  }
  const worth = creditTotalCents + (cash ?? 0);
  if (creditTotalCents > 0 && worth <= 0) {
    problems.push("They pay as much as our cards are worth, or more. That is a sale, not a trade.");
  } else if (newCardsTotalCents !== worth) {
    problems.push(
      `The new cards add up to ${formatCents(newCardsTotalCents)}, but our cards and the cash come to ` +
        `${formatCents(worth)}.`,
    );
  }
  return { lines, creditTotalCents, newCardsTotalCents, taxCents, profitCents, problems, canSave: !problems.length };
}

/** The trade in plain words, before it is saved. The profit is left out while the other person can see the screen. */
export function describeTrade(input: TradeInput, preview: TradePreview, hideCosts = false): string {
  const cash = cashOnTopCents(input) ?? 0;
  const theirs = input.cardsIn.length === 1 ? "a card" : `${input.cardsIn.length} cards`;
  const parts = [
    `They give you ${theirs} worth ${formatCents(preview.newCardsTotalCents)}` +
      (cash < 0 ? ` and ${formatCents(-cash)} in cash.` : cash > 0 ? `, and you pay them ${formatCents(cash)}.` : "."),
  ];
  if (preview.taxCents > 0) parts.push(`Sales tax inside: ${formatCents(preview.taxCents)}.`);
  else if (collectsSalesTax()) parts.push("No sales tax.");
  if (!hideCosts) {
    const { profitCents } = preview;
    parts.push(`You ${profitCents < 0 ? "lose" : "make"} ${formatCents(Math.abs(profitCents))}.`);
  }
  return parts.join(" ");
}
