/**
 * Trade rules (flowchart page B1, section D: trade-in at a store for credit).
 * Our cards go out at the credit the store gives; new cards come in at credit plus any cash paid on top.
 * The app books one entry: credit 4000 for the credit, move each card's cost 1290 -> 5000, debit 1290 for the new
 * cards, credit the bank for the cash part. Pure functions in whole cents.
 */

import type { CardRow } from "../cards/cardsApi";
import {
  ACCOUNT_CARD_INVENTORY,
  formatCents,
  parseCount,
  parseDollarsToCents,
  type JournalLinePreview,
  type PurchaseCardInput,
} from "../purchase/purchaseLogic";

export const ACCOUNT_SALE_OF_GOODS = "4000 Sale of Goods";
export const ACCOUNT_COST_OF_GOODS = "5000 Cost of Goods Sold";
export const ACCOUNT_BUSINESS_BANK = "Business bank account";

export interface TradedCardInput {
  card: Pick<CardRow, "id" | "serial" | "description" | "cost_cents" | "group_count" | "listed_price_cents">;
  /** Credit the store gave for it, as typed. */
  credit: string;
}

export interface TradeInput {
  cardsOut: TradedCardInput[];
  cardsIn: PurchaseCardInput[];
  /** Cash paid on top of the credit, as typed. Empty means none. */
  cashPaid: string;
}

export interface TradePreview {
  lines: JournalLinePreview[];
  creditTotalCents: number;
  newCardsTotalCents: number;
  cashPaidCents: number;
  problems: string[];
  canSave: boolean;
}

/** What leaves inventory: one card out of a group takes its even share (backend cards.py `cost_per_card_cents`). */
export function costLeavingCents({ cost_cents, group_count }: TradedCardInput["card"]): number {
  return group_count > 1 ? Math.floor(cost_cents / group_count) : cost_cents;
}

/** One new card is worth everything we gave, so its value needs no typing. Several cards need their own. */
export function withKnownValue({ cardsOut, cardsIn, cashPaid }: TradeInput): PurchaseCardInput[] {
  if (cardsIn.length !== 1 || cardsIn[0].price.trim()) return cardsIn;
  const given = [cashPaid, ...cardsOut.map(({ credit }) => credit)].map((text) => parseDollarsToCents(text) ?? 0);
  const total = given.reduce((sum, cents) => sum + cents, 0);
  return total > 0 ? [{ ...cardsIn[0], price: (total / 100).toFixed(2) }] : cardsIn;
}

/** `cashFrom` is the account the cash on top comes from: the box at a card show, the bank otherwise. */
export function buildTradePreview(input: TradeInput, cashFrom = ACCOUNT_BUSINESS_BANK): TradePreview {
  const problems: string[] = [];
  const lines: JournalLinePreview[] = [];
  const cashPaid = parseDollarsToCents(input.cashPaid);
  if (cashPaid === null) problems.push("Cash paid is not a dollar amount.");

  let creditTotalCents = 0;
  if (input.cardsOut.length === 0) problems.push("Add at least one of our cards going out.");
  for (const { card, credit: typed } of input.cardsOut) {
    const credit = parseDollarsToCents(typed);
    if (credit === null || credit <= 0) {
      problems.push(`${card.serial} needs the credit given.`);
      continue;
    }
    creditTotalCents += credit;
    const cost = costLeavingCents(card);
    const memo = `${card.serial}, its cost`;
    lines.push(
      { account: ACCOUNT_SALE_OF_GOODS, memo: `${card.serial}, credit given`, debitCents: 0, creditCents: credit },
      { account: ACCOUNT_COST_OF_GOODS, memo, debitCents: cost, creditCents: 0 },
      { account: ACCOUNT_CARD_INVENTORY, memo, debitCents: 0, creditCents: cost },
    );
  }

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

  const cashPaidCents = cashPaid ?? 0;
  if (cashPaidCents > 0) {
    lines.push({ account: cashFrom, memo: "Cash paid on top", debitCents: 0, creditCents: cashPaidCents });
  }
  if (newCardsTotalCents !== creditTotalCents + cashPaidCents) {
    problems.push(
      `New cards add up to ${formatCents(newCardsTotalCents)} but credit plus cash is ` +
        `${formatCents(creditTotalCents + cashPaidCents)}.`,
    );
  }
  return { lines, creditTotalCents, newCardsTotalCents, cashPaidCents, problems, canSave: problems.length === 0 };
}
