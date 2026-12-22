/** The low-value cards kept by count: /api/inventory/low-value (backend/cardlot/routes/low_value_cards.py). */

import { deleteJson, getJson, postJson, putJson } from "../../../lib/apiClient";
import type { PurchaseRequestCard } from "../purchase/purchaseApi";
import type { PartnerName, PaymentMethod, PersonalPaymentChoice } from "../purchase/purchaseLogic";
import type { SalePayment } from "../sale/saleLogic";

const LOW_VALUE_PATH = "/api/inventory/low-value";

export interface LowValueMove {
  id: number;
  kind: "added" | "binder" | "card" | "giveaway" | "sold" | "returned" | "lost" | "counted";
  move_date: string;
  /** Below zero when the cards left. The same goes for the cost. */
  cards: number;
  cost_cents: number;
  note: string;
  show_id: number | null;
  /** The lot they came from, when it is known. */
  lot: string;
  /** The binder or the card they became. */
  binder_serial: string | null;
  binder_description: string | null;
  /** The status of the move's journal entry. Null when nothing was booked. */
  entry_status: string | null;
}

export interface MonthSold {
  /** "2026-12" */
  month: string;
  cards: number;
  /** Without tax and refunds, before any selling fees. */
  price_cents: number;
}

export interface LowValueCards {
  cards: number;
  cost_cents: number;
  /** How much of the cost ever added is not marked as from a lot. */
  no_lot_cents: number;
  books: {
    inventory_account_cents: number;
    cards_cost_cents: number;
    /** 1290 less the cost of every card in the app. Above zero: cost in the books with no card behind it. */
    difference_cents: number;
  };
  /** Sold by count and in binders, the oldest month first. */
  sold: MonthSold[];
  /** The last day any left to be sold or given away, only when that is long ago. */
  idle_since: string | null;
  /** Serials of binders that are still here long after they were made. */
  old_binders: string[];
  /** Newest first. */
  moves: LowValueMove[];
}

export interface AddRequest {
  move_date: string;
  cards: number;
  cost_cents: number;
  note: string;
  /** The lot all of them came from. "" when it isn't known. */
  lot: string;
  /** Null: the cost is already in the books, so the server books nothing. */
  payment: { method: PaymentMethod; partner: PartnerName | null; personal_choice: PersonalPaymentChoice } | null;
  post_now: boolean;
}

export function loadLowValueCards(): Promise<LowValueCards> {
  return getJson<LowValueCards>(LOW_VALUE_PATH);
}

export function addLowValueCards(request: AddRequest): Promise<LowValueMove> {
  return postJson<LowValueMove>(`${LOW_VALUE_PATH}/add`, request);
}

export interface ChangeRequest extends AddRequest {
  /** How they were paid stays as it was, and `payment` is not read. */
  keep_payment: boolean;
}

/** Corrects cards that were added before. */
export function changeAdded(moveId: number, request: ChangeRequest): Promise<LowValueMove> {
  return putJson<LowValueMove>(`${LOW_VALUE_PATH}/moves/${moveId}`, request);
}

export function makeBinder(moveDate: string, cards: number, description: string, lot: string): Promise<LowValueMove> {
  return postJson<LowValueMove>(`${LOW_VALUE_PATH}/binders`, { move_date: moveDate, cards, description, lot });
}

/** Marks part of the pile's cost as from a lot. It books nothing. 0 takes it off. */
export function saveLotShare(lot: string, costCents: number, cards: number | null): Promise<unknown> {
  return putJson(`${LOW_VALUE_PATH}/lots`, { lot, cost_cents: costCents, cards });
}

export interface PullOutRequest {
  move_date: string;
  /** `price_cents` is the cost that comes out of the pile. */
  card: PurchaseRequestCard;
  lot: string;
  bought_on: string | null;
  /** The card is sold already: its sale is saved with it, or neither is. */
  sale: {
    price_cents: number;
    payment_method: SalePayment;
    buyer_state: string;
    reference: string;
    post_now: boolean;
  } | null;
}

/** Logs one card from the pile on its own. */
export function pullCardOut(request: PullOutRequest): Promise<{ card_id: number; serial: string }> {
  return postJson(`${LOW_VALUE_PATH}/cards`, request);
}

export function giveAway(moveDate: string, cards: number, note: string, postNow: boolean): Promise<LowValueMove> {
  return postJson<LowValueMove>(`${LOW_VALUE_PATH}/giveaways`, {
    move_date: moveDate,
    cards,
    note,
    post_now: postNow,
  });
}

/** Cards that were lost, damaged or thrown away. */
export function writeOffLowValue(
  moveDate: string,
  cards: number,
  note: string,
  postNow: boolean,
): Promise<LowValueMove> {
  return postJson<LowValueMove>(`${LOW_VALUE_PATH}/lost`, { move_date: moveDate, cards, note, post_now: postNow });
}

/** What the pile should have held at the end of a day. */
export function loadExpected(on: string): Promise<{ cards: number; cost_cents: number }> {
  return getJson(`${LOW_VALUE_PATH}/count?${new URLSearchParams({ on })}`);
}

/** `areGone`: the missing cards are written off. Otherwise only the number changes, and nothing is booked. */
export function saveCount(
  countDate: string,
  counted: number,
  areGone: boolean,
  postNow: boolean,
): Promise<LowValueMove> {
  return postJson<LowValueMove>(`${LOW_VALUE_PATH}/count`, {
    count_date: countDate,
    counted,
    are_gone: areGone,
    post_now: postNow,
  });
}

export function undoMove(moveId: number): Promise<unknown> {
  return deleteJson(`${LOW_VALUE_PATH}/moves/${moveId}`);
}
