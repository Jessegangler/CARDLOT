/**
 * Partner money requests to the backend (field names from backend/cardlot/routes/events.py):
 * POST /api/bookkeeping/events/contribution (`ContributionIn`), /draw (`DrawIn`), /pay-back (`PayBackIn`).
 * Contributions and pay-backs are saved as Drafts. A draw is always posted at once by the server.
 * BACKEND (B6 C): putting cards in (/contribution-cards) is not on this screen yet.
 */

import { postJson } from "../../../lib/apiClient";
import { parseDollarsToCents } from "../../inventory/purchase/purchaseLogic";
import type { PartnerMoneyInput } from "./partnerMoneyLogic";

const BOOKS_EVENTS = "/api/bookkeeping/events";

export interface PartnerMoneyRequest {
  path: string;
  body: Record<string, unknown>;
}

/** Call only after the preview says the form can be saved. */
export function buildPartnerMoneyRequest(input: PartnerMoneyInput, entryDate: string): PartnerMoneyRequest {
  const amountCents = parseDollarsToCents(input.amount) ?? 0;
  const note = input.note.trim();
  if (input.kind === "contribution") {
    return {
      path: `${BOOKS_EVENTS}/contribution`,
      body: {
        entry_date: entryDate,
        partner: input.partner,
        contribution_type: input.contributionType,
        value_cents: amountCents,
        how_valued: note,
        post_now: false,
      },
    };
  }
  if (input.kind === "draw") {
    return {
      path: `${BOOKS_EVENTS}/draw`,
      body: { entry_date: entryDate, partner: input.partner, amount_cents: amountCents, agreement_note: note },
    };
  }
  return {
    path: `${BOOKS_EVENTS}/pay-back`,
    body: { entry_date: entryDate, partner: input.partner, amount_cents: amountCents, post_now: false },
  };
}

export function postPartnerMoney(request: PartnerMoneyRequest): Promise<unknown> {
  return postJson(request.path, request.body);
}
