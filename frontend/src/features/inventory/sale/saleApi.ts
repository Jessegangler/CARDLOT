/**
 * Direct sale requests (field names from `DirectSaleIn` in backend/cardlot/routes/events.py):
 * GET /api/inventory/cards/by-serial/{serial} to find each card, and, once the buyer has paid,
 * POST /api/bookkeeping/events/direct-sale (posted at once when Jesse saves it, so Reconcile can match it to the
 * PayPal or Venmo line straight away; a Draft for Jesse otherwise. The server works out the tax again).
 * BACKEND (B4 A): the buyer is typed text (`buyer_id` null until the contacts picker is wired).
 */

import { getJson, postJson, putJson } from "../../../lib/apiClient";
import { placeOf } from "../../../lib/places";
import type { CardRow } from "../cards/cardsApi";
import { parseCards } from "../lowValue/lowValueLogic";
import { parseDollarsToCents } from "../purchase/purchaseLogic";
import type { SaleInput, SalePayment, SoldThrough } from "./saleLogic";

export interface FoundCard extends Pick<CardRow, "consignment" | "lowest_price_cents"> {
  id: number;
  serial: string;
  description: string;
  status: string;
}

export function findCard(serial: string): Promise<FoundCard> {
  return getJson<FoundCard>(`/api/inventory/cards/by-serial/${encodeURIComponent(serial.trim().toUpperCase())}`);
}

interface PileRow {
  count: number;
  price_cents: number;
  description: string;
  pile_id?: number | null;
}

/** The low-value cards in the sale, as the server takes them. */
function pileOf({ fromPile }: SaleInput): PileRow[] {
  if (!fromPile) return [];
  return [
    {
      count: parseCards(fromPile.count) ?? 0,
      price_cents: parseDollarsToCents(fromPile.price) ?? 0,
      description: fromPile.description.trim(),
      pile_id: fromPile.pileId,
    },
  ];
}

export interface DirectSaleRequest {
  entry_date: string;
  reference: string;
  post_now: boolean;
  cards: { card_id: number; price_cents: number }[];
  from_pile: PileRow[];
  payment_method: string;
  buyer_state: string;
  shipping_cents: number;
  buyer_id: number | null;
  /** What PayPal or Venmo kept, or null when it isn't known yet. */
  fee_cents: number | null;
  /** One of our own places to sell (#493), or null when the buyer pays us. */
  place_id: number | null;
}

export interface DirectSaleResponse {
  sale_id: number;
  tax_cents: number;
}

/** Call only after the preview says the sale can be saved. */
export function buildDirectSaleRequest(
  input: SaleInput,
  payment: SoldThrough,
  entryDate: string,
  postNow = false,
  feeCents: number | null = null,
): DirectSaleRequest {
  const place = placeOf(payment);
  const kind = place ? `${place.name} sale` : payment === "show_cash" ? "Cash sale" : "Direct sale";
  return {
    entry_date: entryDate,
    reference: `${kind} to ${input.buyerName.trim()}`,
    post_now: postNow,
    cards: input.cards.map((card) => ({ card_id: card.cardId, price_cents: parseDollarsToCents(card.price) ?? 0 })),
    from_pile: pileOf(input),
    payment_method: place?.payment_method ?? payment,
    buyer_state: input.buyerState.trim().toUpperCase(),
    shipping_cents: parseDollarsToCents(input.shipping) ?? 0,
    buyer_id: null,
    fee_cents: feeCents,
    place_id: place?.id ?? null,
  };
}

export function postDirectSale(request: DirectSaleRequest): Promise<DirectSaleResponse> {
  return postJson<DirectSaleResponse>("/api/bookkeeping/events/direct-sale", request);
}

// Sales waiting for payment (#272, part 4): /api/sales/waiting. Saving books nothing; "paid" books it once.

export interface WaitingSale {
  id: number;
  buyer_name: string;
  buyer_state: string;
  payment_method: SalePayment;
  shipping_cents: number;
  cards: { card_id: number; price_cents: number }[];
  from_pile?: PileRow[];
  total_cents: number;
  /** Cards in it that left another way since: it can't be marked paid with them. */
  gone: string[];
  version: number;
  created_at: string;
}

export function loadWaiting(): Promise<WaitingSale[]> {
  return getJson<WaitingSale[]>("/api/sales/waiting");
}

/** A new waiting sale, or a change to the one opened (with the version it was opened at). */
export function saveWaiting(
  input: SaleInput,
  payment: SalePayment,
  opened: { id: number; version: number } | null,
): Promise<WaitingSale> {
  const body = {
    buyer_name: input.buyerName.trim(),
    buyer_state: input.buyerState.trim().toUpperCase(),
    payment_method: payment,
    shipping_cents: parseDollarsToCents(input.shipping) ?? 0,
    cards: input.cards.map((card) => ({ card_id: card.cardId, price_cents: parseDollarsToCents(card.price) ?? 0 })),
    from_pile: pileOf(input),
    version: opened?.version ?? 0,
  };
  return opened ? putJson(`/api/sales/waiting/${opened.id}`, body) : postJson("/api/sales/waiting", body);
}

export function cancelWaiting(id: number): Promise<{ cancelled: boolean }> {
  return postJson(`/api/sales/waiting/${id}/cancel`, {});
}

export function markWaitingPaid(
  id: number,
  paidOn: string,
  feeCents: number | null,
): Promise<{ sale_id: number; entry_id: number }> {
  return postJson(`/api/sales/waiting/${id}/paid`, { paid_on: paidOn, fee_cents: feeCents });
}

/** One of our own PayPal or Venmo sales whose fee isn't entered yet: its profit is before fees. */
export interface SaleWithoutFee {
  sale_id: number;
  sale_date: string;
  /** "Direct sale to Mike". */
  reference: string;
  payment_method: SalePayment;
  received_cents: number;
}

export const loadSalesWithoutFee = () => getJson<SaleWithoutFee[]>("/api/sales/waiting/without-fee");

/** Booked once, in an entry of its own. */
export function addSaleFee(saleId: number, feeCents: number, day: string, postNow: boolean): Promise<unknown> {
  const body = { fee_cents: feeCents, entry_date: day, post_now: postNow };
  return postJson(`/api/bookkeeping/events/sales/${saleId}/fee`, body);
}
