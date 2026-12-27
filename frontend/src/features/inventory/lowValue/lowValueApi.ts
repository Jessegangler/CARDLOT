/** The low-value cards kept by count: /api/inventory/low-value (backend/cardlot/routes/low_value_cards.py). */

import { deleteJson, getJson, postJson, putJson } from "../../../lib/apiClient";
import type { CardConsignment } from "../cards/cardsApi";
import type { PurchaseRequestCard } from "../purchase/purchaseApi";
import type { PartnerName, PaymentMethod, PersonalPaymentChoice } from "../purchase/purchaseLogic";
import type { SalePayment } from "../sale/saleLogic";

const LOW_VALUE_PATH = "/api/inventory/low-value";

export interface LowValueMove {
  id: number;
  kind: "added" | "binder" | "card" | "giveaway" | "sold" | "returned" | "lost" | "counted" | "went back";
  move_date: string;
  /** Below zero when the cards left. The same goes for the cost. */
  cards: number;
  /** Left out for someone who may not see it (#582). */
  cost_cents?: number;
  note: string;
  show_id: number | null;
  /** The lot they came from, when it is known. */
  lot: string;
  /** The binder or the card they became. */
  binder_serial: string | null;
  binder_description: string | null;
  /** The status of the move's journal entry. Null when nothing was booked. */
  entry_status?: string | null;
}

export interface MonthSold {
  /** "2026-12" */
  month: string;
  cards: number;
  /** Without tax and refunds, before any selling fees. Left out for someone who may not see costs, because at a show one
   * price is split by what the cards cost (#582). */
  price_cents?: number;
}

/** Low-value cards kept apart under a name (#481). */
export interface NamedPile {
  id: number;
  name: string;
  /** For one card. */
  asking_price_cents: number | null;
  cards: number;
  /** Left out for someone who may not see it (#582). */
  cost_cents?: number;
  /** The deal of someone else's cards. Null, or left out: they are ours. */
  consignment?: CardConsignment | null;
}

/** Null, or left out: the cards in no named pile. */
export type PileId = number | null | undefined;

/** One pile: the cards in no named pile, or those of `pile_id`. */
export interface LowValueCards {
  pile_id?: PileId;
  /** Every pile with a name, whichever this one is. */
  piles?: NamedPile[];
  cards: number;
  /** This, `no_lot_cents` and `books` are left out for someone who may not see them (#582). */
  cost_cents?: number;
  /** How much of the cost ever added is not marked as from a lot. */
  no_lot_cents?: number;
  books?: {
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
  pile_id?: PileId;
  payment: { method: PaymentMethod; partner: PartnerName | null; personal_choice: PersonalPaymentChoice } | null;
  post_now: boolean;
}

export function loadLowValueCards(pileId?: PileId): Promise<LowValueCards> {
  return getJson<LowValueCards>(pileId ? `${LOW_VALUE_PATH}?pile_id=${pileId}` : LOW_VALUE_PATH);
}

/** A new pile, or another name or asking price for the one with this id. */
export function savePile(name: string, askingPriceCents: number | null, pileId: PileId): Promise<NamedPile> {
  const body = { name, asking_price_cents: askingPriceCents };
  if (pileId) return putJson<NamedPile>(`${LOW_VALUE_PATH}/piles/${pileId}`, body);
  return postJson<NamedPile>(`${LOW_VALUE_PATH}/piles`, body);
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

export function makeBinder(
  moveDate: string,
  cards: number,
  description: string,
  lot: string,
  pileId?: PileId,
): Promise<LowValueMove> {
  const body = { move_date: moveDate, cards, description, lot, pile_id: pileId };
  return postJson<LowValueMove>(`${LOW_VALUE_PATH}/binders`, body);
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
  pile_id?: PileId;
  bought_on: string | null;
  /** The card is sold already: its sale is saved with it, or neither is. */
  sale: {
    price_cents: number;
    payment_method: SalePayment;
    buyer_state: string;
    reference: string;
    post_now: boolean;
    fee_cents: number | null;
  } | null;
}

/** Logs one card from the pile on its own. */
export function pullCardOut(request: PullOutRequest): Promise<{ card_id: number; serial: string }> {
  return postJson(`${LOW_VALUE_PATH}/cards`, request);
}

export function giveAway(
  moveDate: string,
  cards: number,
  note: string,
  postNow: boolean,
  pileId?: PileId,
): Promise<LowValueMove> {
  return postJson<LowValueMove>(`${LOW_VALUE_PATH}/giveaways`, {
    move_date: moveDate,
    cards,
    note,
    post_now: postNow,
    pile_id: pileId,
  });
}

/** Cards that were lost, damaged or thrown away. */
export function writeOffLowValue(
  moveDate: string,
  cards: number,
  note: string,
  postNow: boolean,
  pileId?: PileId,
): Promise<LowValueMove> {
  const body = { move_date: moveDate, cards, note, post_now: postNow, pile_id: pileId };
  return postJson<LowValueMove>(`${LOW_VALUE_PATH}/lost`, body);
}

/** Someone else's cards that we lost, and what we owe their owner for them. */
export function loseTheirs(
  pileId: number,
  moveDate: string,
  cards: number,
  note: string,
  owedCents: number,
  postNow: boolean,
): Promise<LowValueMove> {
  const body = { pile_id: pileId, move_date: moveDate, cards, note, owed_cents: owedCents, post_now: postNow };
  return postJson<LowValueMove>(`${LOW_VALUE_PATH}/lost`, body);
}

/** Someone else's unsold cards went back to them. */
export function giveTheirsBack(pileId: number, moveDate: string, cards: number): Promise<LowValueMove> {
  return postJson<LowValueMove>(`${LOW_VALUE_PATH}/back`, { pile_id: pileId, move_date: moveDate, cards });
}

/** What the pile should have held at the end of a day. */
export function loadExpected(on: string, pileId?: PileId): Promise<{ cards: number; cost_cents?: number }> {
  const params = new URLSearchParams(pileId ? { on, pile_id: String(pileId) } : { on });
  return getJson(`${LOW_VALUE_PATH}/count?${params}`);
}

/** `areGone`: the missing cards are written off. Otherwise only the number changes, and nothing is booked. */
export function saveCount(
  countDate: string,
  counted: number,
  areGone: boolean,
  postNow: boolean,
  pileId?: PileId,
): Promise<LowValueMove> {
  return postJson<LowValueMove>(`${LOW_VALUE_PATH}/count`, {
    count_date: countDate,
    counted,
    are_gone: areGone,
    pile_id: pileId,
    post_now: postNow,
  });
}

export function undoMove(moveId: number): Promise<unknown> {
  return deleteJson(`${LOW_VALUE_PATH}/moves/${moveId}`);
}
