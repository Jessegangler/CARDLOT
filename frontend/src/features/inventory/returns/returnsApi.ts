/**
 * Refunds, returned cards and write-offs. The sales come from GET /api/bookkeeping/sale-records
 * (backend/cardlot/routes/sale_records.py); what is saved goes to the events in backend/cardlot/routes/events.py.
 */

import { getJson, postJson } from "../../../lib/apiClient";
import type { CardRow } from "../cards/cardsApi";
import type { SalePayment } from "../sale/saleLogic";
import type { RefundCase, RefundPreview } from "./refundLogic";

const RECORDS_PATH = "/api/bookkeeping/sale-records";
const EVENTS_PATH = "/api/bookkeeping/events";

export interface SaleRecordItem {
  id: number;
  card_id: number;
  serial: string;
  description: string;
  price_cents: number;
  refunded_cents: number;
  cost_cents: number;
  /** What its owner gets of the price, when it belongs to someone else. */
  owner_share_cents: number;
  outcome: "sold" | "cancelled" | "returned" | "lost_or_refunded";
  /** The buyer has the whole price back, and nobody has said yet whether the card came back. */
  waiting: boolean;
}

/** Low-value cards sold by count. `returned` of them are back in the pile. */
export interface SaleRecordPileItem {
  id: number;
  description: string;
  count: number;
  price_cents: number;
  refunded_cents: number;
  cost_cents: number;
  /** What its owner gets of the price, when it belongs to someone else. */
  owner_share_cents: number;
  returned: number;
}

export interface SaleRecord {
  id: number;
  channel: string;
  sale_date: string;
  /** "Direct sale to ...", or the show. Empty for eBay, which has an order number instead. */
  reference: string;
  order_number: string;
  payment_method: SalePayment | "bank" | "ebay";
  shipping_cents: number;
  shipping_refunded_cents: number;
  tax_cents: number;
  /** The tax is on the shipping too, so refunded shipping gives some back. */
  shipping_taxed: boolean;
  /** False for eBay: its refunds come in with the payout. */
  can_refund: boolean;
  /** It was paid in a way that charges fees (PayPal, Venmo). */
  has_fees: boolean;
  items: SaleRecordItem[];
  pile_items: SaleRecordPileItem[];
}

export function findSales(search: string): Promise<SaleRecord[]> {
  return getJson<SaleRecord[]>(`${RECORDS_PATH}?${new URLSearchParams({ search })}`);
}

export function loadWaitingSales(): Promise<SaleRecord[]> {
  return getJson<SaleRecord[]>(`${RECORDS_PATH}?waiting=true`);
}

/** Call only after the preview says the refund can be saved. */
export function postRefund(
  sale: SaleRecord,
  refundCase: RefundCase,
  preview: RefundPreview,
  entryDate: string,
  postNow: boolean,
): Promise<unknown> {
  const shared = { entry_date: entryDate, post_now: postNow };
  if (refundCase === "cancelled") return postJson(`${EVENTS_PATH}/sales/${sale.id}/cancel`, shared);
  return postJson(`${EVENTS_PATH}/sales/${sale.id}/refund`, {
    ...shared,
    refunds: preview.refunds,
    pile_refunds: preview.pileRefunds,
    shipping_refund_cents: preview.shippingCents,
    card_coming_back: refundCase === "coming_back",
    fee_returned_cents: preview.feeReturnedCents,
    dispute_fee_cents: preview.disputeFeeCents,
  });
}

/** `conditionOk` false: the card came back damaged, or it never came back. */
export function postReturn(
  saleItemId: number,
  conditionOk: boolean,
  entryDate: string,
  postNow: boolean,
): Promise<unknown> {
  return postJson(`${EVENTS_PATH}/sale-items/${saleItemId}/return-received`, {
    entry_date: entryDate,
    condition_ok: conditionOk,
    post_now: postNow,
  });
}

/** Low-value cards that eBay sold by count: `cardsBack` of them are in their pile again. */
export function postPileReturned(
  pileItemId: number,
  cardsBack: number,
  entryDate: string,
  postNow: boolean,
): Promise<unknown> {
  return postJson(`${EVENTS_PATH}/sale-pile-items/${pileItemId}/returned`, {
    entry_date: entryDate,
    cards_back: cardsBack,
    post_now: postNow,
  });
}

export function findStockCard(serial: string): Promise<CardRow> {
  return getJson<CardRow>(`/api/inventory/cards/by-serial/${encodeURIComponent(serial.trim().toUpperCase())}`);
}

export interface WrittenOff {
  /** Serials. `left_out` are sold, already gone, at the grader, with a seller, or have no cost. `listed` may still be on eBay. */
  cards: string[];
  cost_cents: number;
  left_out: string[];
  listed: string[];
}

/** Several cards at once: lost or damaged, or given away. */
export function postWriteOffSeveral(
  cardIds: number[],
  givenAway: boolean,
  reason: string,
  entryDate: string,
  postNow: boolean,
): Promise<WrittenOff> {
  return postJson<WrittenOff>(`${EVENTS_PATH}/write-off/several`, {
    card_ids: cardIds,
    given_away: givenAway,
    reason,
    entry_date: entryDate,
    post_now: postNow,
  });
}

export function postWriteOff(cardId: number, reason: string, entryDate: string, postNow: boolean): Promise<unknown> {
  return postJson(`${EVENTS_PATH}/write-off`, { card_id: cardId, reason, entry_date: entryDate, post_now: postNow });
}
