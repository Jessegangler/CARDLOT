/**
 * Partner money requests to the backend (field names from backend/cardlot/routes/events.py):
 * POST /api/bookkeeping/events/contribution (`ContributionIn`), /draw (`DrawIn`), /pay-back (`PayBackIn`).
 * Pay-backs are saved as Drafts. A draw is always posted at once by the server. What a partner puts in posts at once
 * when Jesse saves it, and is a Draft for Jesse otherwise.
 * Cash from several partners goes to /contributions, which also lists, changes and undoes what was put in.
 * Cards go to /contribution-cards (`CardContributionIn`).
 */

import { deleteJson, getJson, postJson, putJson } from "../../../lib/apiClient";
import { requestCard, type PurchaseResponse } from "../../inventory/purchase/purchaseApi";
import { parseDollarsToCents, type PartnerName, type PurchaseCardInput } from "../../inventory/purchase/purchaseLogic";
import { cardsNote, type ContributionType, type PartnerMoneyInput } from "./partnerMoneyLogic";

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
        post_now: input.isApprover,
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

/** Something a partner put in, their own cards left out. */
export interface Contribution {
  entry_id: number;
  entry_date: string;
  status: string;
  partner: PartnerName;
  contribution_type: Exclude<ContributionType, "cards">;
  value_cents: number;
  how_valued: string;
}

export function loadContributions(): Promise<Contribution[]> {
  return getJson<Contribution[]>(`${BOOKS_EVENTS}/contributions`);
}

/** Cash from one or more partners, each their own amount in cents. */
export function postTogether(
  entryDate: string,
  contributionType: ContributionType,
  amounts: Partial<Record<PartnerName, number>>,
  note: string,
  postNow: boolean,
): Promise<unknown> {
  return postJson(`${BOOKS_EVENTS}/contributions`, {
    entry_date: entryDate,
    contribution_type: contributionType,
    amounts,
    how_valued: note,
    post_now: postNow,
  });
}

export function changeContribution(entryId: number, changed: Omit<Contribution, "entry_id" | "status">) {
  return putJson<unknown>(`${BOOKS_EVENTS}/contributions/${entryId}`, changed);
}

export function undoContribution(entryId: number): Promise<unknown> {
  return deleteJson(`${BOOKS_EVENTS}/contributions/${entryId}`);
}

export interface CardContribution {
  partner: PartnerName;
  cards: PurchaseCardInput[];
  /** How the partner knows what they paid. */
  note: string;
  entryDate: string;
}

export function postCardContribution(form: CardContribution, postNow: boolean): Promise<PurchaseResponse> {
  return postJson<PurchaseResponse>(`${BOOKS_EVENTS}/contribution-cards`, {
    entry_date: form.entryDate,
    partner: form.partner,
    cards: form.cards.map(requestCard),
    how_valued: cardsNote(form.note, form.partner),
    post_now: postNow,
  });
}
