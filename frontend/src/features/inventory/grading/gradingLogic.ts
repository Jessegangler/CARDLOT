/**
 * Grading rules (flowchart B1 E: send cards to PSA, Beckett, SGC, CGC or another grader). Each card's cost goes up by the fee plus an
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

/** The graders offered by name. Any other one can be typed in (GraderField.tsx). */
export const GRADERS = ["PSA", "Beckett", "SGC", "CGC"];
/** As long as the server takes a grader's name. */
export const GRADER_NAME_LENGTH = 20;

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

/** Whole days from one YYYY-MM-DD day to another. */
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);
}

export type DueLook = "late" | "soon" | "later" | "none";
const SOON_DAYS = 7;

/** When a submission is due, in words, and how much it should stand out. */
export function dueNote(expectedReturn: string | null, today: string): { text: string; look: DueLook } {
  if (!expectedReturn) return { text: "No return date", look: "none" };
  const days = daysBetween(today, expectedReturn);
  if (days < 0) return { text: `${countDays(-days)} late`, look: "late" };
  if (days === 0) return { text: "Due today", look: "soon" };
  return { text: `Due in ${countDays(days)}`, look: days <= SOON_DAYS ? "soon" : "later" };
}

export const countDays = (days: number) => `${days} day${days === 1 ? "" : "s"}`;

/** The grader an old entry's words name ("Grading: PSA"), to start its details with. */
export function graderIn(reference: string): string {
  return GRADERS.find((grader) => reference.toLowerCase().includes(grader.toLowerCase())) ?? "PSA";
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
