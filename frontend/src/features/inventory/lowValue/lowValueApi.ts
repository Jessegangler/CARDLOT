/** The low-value cards kept by count: /api/inventory/low-value (backend/cardlot/routes/low_value_cards.py). */

import { deleteJson, getJson, postJson } from "../../../lib/apiClient";
import type { PartnerName, PaymentMethod, PersonalPaymentChoice } from "../purchase/purchaseLogic";

const LOW_VALUE_PATH = "/api/inventory/low-value";

export interface LowValueMove {
  id: number;
  kind: "added" | "binder" | "giveaway" | "sold";
  move_date: string;
  /** Below zero when the cards left. The same goes for the cost. */
  cards: number;
  cost_cents: number;
  note: string;
  show_id: number | null;
  binder_serial: string | null;
  binder_description: string | null;
  /** The status of the move's journal entry. Null when nothing was booked. */
  entry_status: string | null;
}

export interface LowValueCards {
  cards: number;
  cost_cents: number;
  books: {
    inventory_account_cents: number;
    cards_cost_cents: number;
    /** 1290 less the cost of every card in the app. Above zero: cost in the books with no card behind it. */
    difference_cents: number;
  };
  /** Newest first. */
  moves: LowValueMove[];
}

export interface AddRequest {
  move_date: string;
  cards: number;
  cost_cents: number;
  note: string;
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

export function makeBinder(moveDate: string, cards: number, description: string): Promise<LowValueMove> {
  return postJson<LowValueMove>(`${LOW_VALUE_PATH}/binders`, { move_date: moveDate, cards, description });
}

export function giveAway(moveDate: string, cards: number, note: string, postNow: boolean): Promise<LowValueMove> {
  return postJson<LowValueMove>(`${LOW_VALUE_PATH}/giveaways`, {
    move_date: moveDate,
    cards,
    note,
    post_now: postNow,
  });
}

export function undoMove(moveId: number): Promise<unknown> {
  return deleteJson(`${LOW_VALUE_PATH}/moves/${moveId}`);
}
