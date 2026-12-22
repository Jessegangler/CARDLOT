/**
 * Direct sale requests (field names from `DirectSaleIn` in backend/cardlot/routes/events.py):
 * GET /api/inventory/cards/by-serial/{serial} to find each card, and, once the buyer has paid,
 * POST /api/bookkeeping/events/direct-sale (posted at once when Jesse saves it, so Reconcile can match it to the
 * PayPal or Venmo line straight away; a Draft for Jesse otherwise. The server works out the tax again).
 * BACKEND (B4 A): the buyer is typed text (`buyer_id` null until the contacts picker is wired), and cards can't be
 * reserved while the invoice is out: nothing marks a card reserved yet.
 */

import { getJson, postJson } from "../../../lib/apiClient";
import type { CardRow } from "../cards/cardsApi";
import { parseCards } from "../lowValue/lowValueLogic";
import { parseDollarsToCents } from "../purchase/purchaseLogic";
import type { SaleInput, SalePayment } from "./saleLogic";

export interface FoundCard extends Pick<CardRow, "consignment" | "lowest_price_cents"> {
  id: number;
  serial: string;
  description: string;
  status: string;
}

export function findCard(serial: string): Promise<FoundCard> {
  return getJson<FoundCard>(`/api/inventory/cards/by-serial/${encodeURIComponent(serial.trim().toUpperCase())}`);
}

export interface DirectSaleRequest {
  entry_date: string;
  reference: string;
  post_now: boolean;
  cards: { card_id: number; price_cents: number }[];
  from_pile: { count: number; price_cents: number; description: string }[];
  payment_method: SalePayment;
  buyer_state: string;
  shipping_cents: number;
  buyer_id: number | null;
}

export interface DirectSaleResponse {
  sale_id: number;
  tax_cents: number;
}

/** Call only after the preview says the sale can be saved. */
export function buildDirectSaleRequest(
  input: SaleInput,
  payment: SalePayment,
  entryDate: string,
  postNow = false,
): DirectSaleRequest {
  return {
    entry_date: entryDate,
    reference: `${payment === "show_cash" ? "Cash sale" : "Direct sale"} to ${input.buyerName.trim()}`,
    post_now: postNow,
    cards: input.cards.map((card) => ({ card_id: card.cardId, price_cents: parseDollarsToCents(card.price) ?? 0 })),
    from_pile: input.fromPile
      ? [
          {
            count: parseCards(input.fromPile.count) ?? 0,
            price_cents: parseDollarsToCents(input.fromPile.price) ?? 0,
            description: input.fromPile.description.trim(),
          },
        ]
      : [],
    payment_method: payment,
    buyer_state: input.buyerState.trim().toUpperCase(),
    shipping_cents: parseDollarsToCents(input.shipping) ?? 0,
    buyer_id: null,
  };
}

export function postDirectSale(request: DirectSaleRequest): Promise<DirectSaleResponse> {
  return postJson<DirectSaleResponse>("/api/bookkeeping/events/direct-sale", request);
}
