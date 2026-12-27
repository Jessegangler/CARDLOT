/**
 * Grading requests. Sending is a money event: POST /api/bookkeeping/events/grading (`GradingIn` in
 * backend/cardlot/routes/events.py) puts the cards At grader, raises their cost and leaves a Draft for Jesse.
 * The At grader page reads and changes /api/inventory/grading (backend/cardlot/routes/grading.py); no money moves there.
 */

import { getJson, postJson, putJson } from "../../../lib/apiClient";
import { parseDollarsToCents } from "../purchase/purchaseLogic";
import type { GradingInput } from "./gradingLogic";

const EVENTS = "/api/bookkeeping/events";
const AT_GRADER = "/api/inventory/grading";

export interface GradingRequest {
  entry_date: string;
  reference: string;
  post_now: boolean;
  card_ids: number[];
  fee_per_card_cents: number;
  shipping_and_insurance_cents: number;
  payment: { method: string; partner: string | null; personal_choice: string | null };
  grader: string;
  expected_return: string | null;
}

/** Call only after the preview says the form can be saved. */
export function buildGradingRequest(
  input: GradingInput,
  entryDate: string,
  grader: string,
  expectedReturn: string,
): GradingRequest {
  const isPartnerPaid = input.payment === "partner_personal";
  return {
    entry_date: entryDate,
    reference: `Grading: ${grader}`,
    post_now: false,
    card_ids: input.cards.map((card) => card.cardId),
    fee_per_card_cents: parseDollarsToCents(input.feePerCard) ?? 0,
    shipping_and_insurance_cents: parseDollarsToCents(input.shippingAndInsurance) ?? 0,
    payment: {
      method: input.payment,
      partner: isPartnerPaid ? input.partner : null,
      personal_choice: isPartnerPaid ? input.personalChoice : null,
    },
    grader,
    expected_return: expectedReturn || null,
  };
}

export function postGrading(request: GradingRequest): Promise<unknown> {
  return postJson(`${EVENTS}/grading`, request);
}

export interface SentCard {
  id: number;
  serial: string;
  description: string;
  /** What sending it added to its cost, or null when it isn't known. */
  /** Left out for someone who may not see it (#582). */
  added_cents?: number | null;
}

/** The entry that booked the fee. */
export interface SentEntry {
  id: number;
  entry_date: string;
  reference: string;
  status: string;
}

export interface SubmissionDetails {
  grader: string;
  sent_date: string;
  expected_return: string | null;
}

export interface Submission extends SubmissionDetails {
  id: number;
  /** Only the cards still at the grader; `returned` counts the others. */
  cards: SentCard[];
  returned: number;
  entry: SentEntry | null;
}

/** Cards sent together before CARDLOT kept the details. */
export interface CardsWithoutDetails {
  entry: SentEntry | null;
  cards: SentCard[];
}

export interface AtGrader {
  submissions: Submission[];
  without_details: CardsWithoutDetails[];
}

export interface ReturnedCard {
  card_id: number;
  grade: string;
  cert_number: string;
}

export function loadAtGrader(): Promise<AtGrader> {
  return getJson<AtGrader>(AT_GRADER);
}

export function fillInDetails(cardIds: number[], details: SubmissionDetails): Promise<Submission> {
  return postJson<Submission>(AT_GRADER, { ...details, card_ids: cardIds });
}

export function changeDetails(submissionId: number, details: SubmissionDetails): Promise<Submission> {
  return putJson<Submission>(`${AT_GRADER}/${submissionId}`, details);
}

/** The cards go back on Hold with their grade and cert number: all of them or none. */
export function markReceived(cards: ReturnedCard[], returnedDate: string): Promise<unknown> {
  return postJson(`${AT_GRADER}/received`, { returned_date: returnedDate, cards });
}
