/**
 * Grading requests (field names from `GradingIn` in backend/cardlot/routes/events.py):
 * GET /api/inventory/cards/by-serial/{serial} to find each card,
 * POST /api/bookkeeping/events/grading to send them (cards go to At grader, cost goes up; a Draft for Jesse),
 * POST /api/bookkeeping/events/grading/{card_id}/received when a card comes back.
 */

import { getJson, postJson } from "../../../lib/apiClient";
import { parseDollarsToCents } from "../purchase/purchaseLogic";
import type { Grader, GradingInput } from "./gradingLogic";

const EVENTS = "/api/bookkeeping/events";

export interface FoundCard {
  id: number;
  serial: string;
  description: string;
  status: string;
}

export function findCard(serial: string): Promise<FoundCard> {
  return getJson<FoundCard>(`/api/inventory/cards/by-serial/${encodeURIComponent(serial.trim().toUpperCase())}`);
}

export interface GradingRequest {
  entry_date: string;
  reference: string;
  post_now: boolean;
  card_ids: number[];
  fee_per_card_cents: number;
  shipping_and_insurance_cents: number;
  payment: { method: string; partner: string | null; personal_choice: string | null };
}

/** Call only after the preview says the form can be saved. */
export function buildGradingRequest(input: GradingInput, entryDate: string, grader: Grader): GradingRequest {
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
  };
}

export function postGrading(request: GradingRequest): Promise<unknown> {
  return postJson(`${EVENTS}/grading`, request);
}

export function markReceived(cardId: number): Promise<FoundCard> {
  return postJson<FoundCard>(`${EVENTS}/grading/${cardId}/received`, {});
}
