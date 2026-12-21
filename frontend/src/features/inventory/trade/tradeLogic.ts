/**
 * Trade rules (flowchart page B1, section D: trade-in at a store for credit).
 * Our cards go out at the credit the store gives; new cards come in at credit plus any cash paid on top.
 * The app posts one entry: credit 4000 for the credit, move each card's cost 1290 -> 5000, debit 1290 for the new
 * cards, credit the bank for the cash part. Pure functions in whole cents.
 */

import {
  ACCOUNT_CARD_INVENTORY,
  formatCents,
  parseCount,
  parseDollarsToCents,
  type JournalLinePreview,
  type PurchaseCardInput,
} from "../purchase/purchaseLogic";

export const ACCOUNT_SALE_OF_GOODS = "4000 Sale of Goods";
export const ACCOUNT_BUSINESS_BANK = "Business bank account";

export interface TradedCardInput {
  /** Our card's serial number, e.g. "CL-000412". */
  serial: string;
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

const SERIAL_PATTERN = /^CL-\d{6}$/;

export function normaliseSerial(text: string): string {
  return text.trim().toUpperCase();
}

export function buildTradePreview(input: TradeInput): TradePreview {
  const problems: string[] = [];
  const lines: JournalLinePreview[] = [];
  const cashPaid = parseDollarsToCents(input.cashPaid);
  if (cashPaid === null) problems.push("Cash paid is not a dollar amount.");

  let creditTotalCents = 0;
  if (input.cardsOut.length === 0) problems.push("Add at least one of our cards going out.");
  const seen = new Set<string>();
  input.cardsOut.forEach((card, index) => {
    const position = `Our card ${index + 1}`;
    const serial = normaliseSerial(card.serial);
    const credit = parseDollarsToCents(card.credit);
    if (!SERIAL_PATTERN.test(serial)) problems.push(`${position} needs a serial number like CL-000412.`);
    else if (seen.has(serial)) problems.push(`${serial} is listed twice.`);
    seen.add(serial);
    if (credit === null || credit <= 0) {
      problems.push(`${position} needs the credit given.`);
      return;
    }
    creditTotalCents += credit;
    const name = serial || position;
    // The card's cost also moves from 1290 to 5000. The server knows the cost; the screen says so in a note.
    lines.push({ account: ACCOUNT_SALE_OF_GOODS, memo: `${name}, credit given`, debitCents: 0, creditCents: credit });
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

  const cashPaidCents = cashPaid ?? 0;
  if (cashPaidCents > 0) {
    lines.push({ account: ACCOUNT_BUSINESS_BANK, memo: "Cash paid on top", debitCents: 0, creditCents: cashPaidCents });
  }
  if (newCardsTotalCents !== creditTotalCents + cashPaidCents) {
    problems.push(
      `New cards add up to ${formatCents(newCardsTotalCents)} but credit plus cash is ` +
        `${formatCents(creditTotalCents + cashPaidCents)}.`,
    );
  }
  return { lines, creditTotalCents, newCardsTotalCents, cashPaidCents, problems, canSave: problems.length === 0 };
}
