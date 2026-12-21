/**
 * Grading rules (flowchart B1 E: send cards to PSA, Beckett or SGC). Each card's cost goes up by the fee plus an
 * even share of shipping and insurance (leftover cents to the first card, as the server's `split_even` does).
 * The total is credited to what paid. Pure functions in whole cents.
 */

import {
  creditAccount,
  parseDollarsToCents,
  type PartnerName,
  type PaymentMethod,
  type PersonalPaymentChoice,
} from "../purchase/purchaseLogic";

export type Grader = "PSA" | "Beckett" | "SGC";
export const GRADERS: Grader[] = ["PSA", "Beckett", "SGC"];

export interface GradingCard {
  cardId: number;
  serial: string;
  description: string;
}

export interface GradingInput {
  cards: GradingCard[];
  feePerCard: string;
  shippingAndInsurance: string;
  payment: PaymentMethod;
  partner: PartnerName;
  personalChoice: PersonalPaymentChoice;
}

export interface GradingPreview {
  /** What each card's cost goes up by, in the order of `cards`. */
  addedCents: number[];
  totalCents: number;
  paidFrom: string;
  problems: string[];
  canSave: boolean;
}

/** Even split; leftover cents go to the first card (backend money.py `split_even`). */
export function splitEven(totalCents: number, count: number): number[] {
  if (count === 0) return [];
  const share = Math.floor(totalCents / count);
  const parts = Array.from({ length: count }, () => share);
  parts[0] += totalCents - share * count;
  return parts;
}

export function buildGradingPreview(input: GradingInput): GradingPreview {
  const problems: string[] = [];
  const fee = parseDollarsToCents(input.feePerCard);
  const shipping = parseDollarsToCents(input.shippingAndInsurance);
  if (input.cards.length === 0) problems.push("Add at least one card to send.");
  if (fee === null || fee <= 0) problems.push("Enter the grading fee per card.");
  if (shipping === null) problems.push("Shipping and insurance is not a dollar amount.");
  if (input.payment === "partner_personal" && input.personalChoice === null) {
    problems.push("A partner paid personally: pick pay back or add to capital.");
  }
  const shares = splitEven(shipping ?? 0, input.cards.length);
  const addedCents = shares.map((share) => (fee ?? 0) + share);
  return {
    addedCents,
    totalCents: addedCents.reduce((sum, each) => sum + each, 0),
    paidFrom: creditAccount(input),
    problems,
    canSave: problems.length === 0,
  };
}
