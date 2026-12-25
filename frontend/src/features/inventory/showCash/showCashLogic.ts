/**
 * Show cash rules (flowchart page B1, section C: buying with cash at a card show).
 * Take cash out: debit 1280 Cash-on-Hand, credit the bank. Put it back: debit the bank, credit 1280.
 * Close the show: cash left should be what was taken out minus what was spent; Lucas counts the real amount.
 * Pure functions in whole cents, so they can be tested without React or the server.
 */

import { parseDollarsToCents } from "../purchase/purchaseLogic";

export type ShowCashStep = "take_out" | "close" | "deposit";

export interface CloseShowInput {
  /** Cash taken out of the bank for this show, as typed. */
  takenOut: string;
  /** Cash spent at the show (the show-cash purchases), as typed. */
  spent: string;
  /** The cash Lucas actually counted at the end, as typed. */
  counted: string;
}

export interface CloseShowResult {
  expectedLeftCents: number;
  countedCents: number;
  /** Counted minus expected. Above zero: over. Below zero: short. */
  differenceCents: number;
  problems: string[];
}

export function closeShow(input: CloseShowInput): CloseShowResult {
  const problems: string[] = [];
  const takenOut = parseDollarsToCents(input.takenOut);
  const spent = parseDollarsToCents(input.spent);
  const counted = parseDollarsToCents(input.counted);
  if (takenOut === null) problems.push("Cash taken out is not a dollar amount.");
  if (spent === null) problems.push("Cash spent is not a dollar amount.");
  if (counted === null) problems.push("Cash counted is not a dollar amount.");
  const expectedLeftCents = (takenOut ?? 0) - (spent ?? 0);
  if (takenOut !== null && spent !== null && expectedLeftCents < 0) {
    problems.push("More was spent than was taken out. Check both amounts.");
  }
  const countedCents = counted ?? 0;
  return { expectedLeftCents, countedCents, differenceCents: countedCents - expectedLeftCents, problems };
}

/** One line a person can read aloud: "Cash matches", "$2.00 over" or "$5.00 short". */
export function describeDifference(differenceCents: number, format: (cents: number) => string): string {
  if (differenceCents === 0) return "Cash matches.";
  const amount = format(Math.abs(differenceCents));
  const overOrShort = differenceCents > 0 ? "over" : "short";
  return `${amount} ${overOrShort}. Saving the count flags it for the approver.`;
}

/** An amount to move between the bank and cash on hand: blocks Save unless it is a dollar amount above zero. */
export function transferAmountProblem(text: string): string | null {
  const cents = parseDollarsToCents(text);
  if (cents === null) return "The amount is not a dollar amount.";
  if (cents <= 0) return "Enter an amount above zero.";
  return null;
}
