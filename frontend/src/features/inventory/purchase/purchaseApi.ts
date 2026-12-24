/**
 * Sends a purchase to the backend: POST /api/bookkeeping/events/purchase (flowchart B1 A).
 * The URL and every field name live here so a backend change touches one file.
 * Field names follow `PurchaseIn` in backend/cardlot/routes/events.py.
 */

import { postJson } from "../../../lib/apiClient";
import { loadFilterChoices } from "../cards/cardsApi";
import type {
  PartnerName,
  PaymentMethod,
  PersonalPaymentChoice,
  PurchaseCardDetails,
  PurchaseCardInput,
  PurchaseChannel,
  PurchaseInput,
} from "./purchaseLogic";
import { isLot, nextLotName, parseCount, parseDollarsToCents } from "./purchaseLogic";

const PURCHASE_PATH = "/api/bookkeeping/events/purchase";

export interface PurchaseRequestCard extends Partial<PurchaseCardDetails> {
  description: string;
  price_cents: number;
  group_count: number;
  sport: string;
  assigned_to: string;
}

export interface PurchaseRequest {
  /** The form's own id. Saving again after a lost answer sends the same one, so nothing is booked twice (#524). */
  client_id?: string;
  entry_date: string;
  reference: string;
  /** False: the entry waits as a Draft until Jesse posts it (only Jesse can post). */
  post_now: boolean;
  cards: PurchaseRequestCard[];
  channel: PurchaseChannel;
  /** The lot the cards go in, for the lot tracker. "" is none. */
  lot: string;
  cards_total_cents: number;
  shipping_cents: number;
  sales_tax_cents: number;
  payment: {
    method: PaymentMethod;
    partner: PartnerName | null;
    personal_choice: PersonalPaymentChoice | null;
  };
  /** A contact's id. Always null: the screen takes the vendor as text, in `reference`. */
  vendor_id: number | null;
}

export interface PurchaseResponse {
  entry: { id: number; status: string };
  cards: { id: number; serial: string; description: string; lot?: string }[];
  warnings: string[];
}

export interface PurchaseForm extends PurchaseInput {
  /** Left out by a form that can still be saved twice, such as Bulk add. */
  clientId?: string;
  entryDate: string;
  /** Free-text label for the entry, e.g. the vendor name. */
  reference: string;
  lot?: string;
  channel?: PurchaseChannel;
}

/** A new card as the server takes it (`NewCardIn`), in a purchase or a partner's contribution. */
export function requestCard(card: PurchaseCardInput): PurchaseRequestCard {
  return {
    description: card.description.trim(),
    price_cents: parseDollarsToCents(card.price) ?? 0,
    group_count: parseCount(card.count) ?? 1,
    sport: card.sport ?? "",
    assigned_to: card.assignedTo ?? "",
    ...card.details,
  };
}

/** Turns the screen's form into the request body. Call it only after the preview says the form can be saved. */
export function buildPurchaseRequest(form: PurchaseForm, postNow = false): PurchaseRequest {
  const isPartnerPaid = form.payment === "partner_personal";
  return {
    client_id: form.clientId,
    entry_date: form.entryDate,
    reference: form.reference.trim(),
    post_now: postNow,
    cards: form.cards.map(requestCard),
    channel: form.channel ?? "none",
    lot: form.lot?.trim() ?? "",
    cards_total_cents: parseDollarsToCents(form.receiptCardTotal) ?? 0,
    shipping_cents: parseDollarsToCents(form.shippingPaid) ?? 0,
    sales_tax_cents: parseDollarsToCents(form.salesTaxPaid) ?? 0,
    payment: {
      method: form.payment,
      partner: isPartnerPaid ? form.partner : null,
      personal_choice: isPartnerPaid ? form.personalChoice : null,
    },
    vendor_id: null,
  };
}

export function postPurchase(request: PurchaseRequest): Promise<PurchaseResponse> {
  return postJson<PurchaseResponse>(PURCHASE_PATH, request);
}

/** The new lot for cards about to be bought together, numbered after the vendor's earlier ones. "" for a single card. */
export async function newLotFor(vendor: string, cardCount: number): Promise<string> {
  if (!isLot(cardCount)) return "";
  return nextLotName(vendor, (await loadFilterChoices()).lots);
}
