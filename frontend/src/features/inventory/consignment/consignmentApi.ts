/** /api/consignments (backend/cardlot/routes/consignments.py): "in" is someone else's cards, "out" is ours. */

import { getJson, postJson, putJson } from "../../../lib/apiClient";
import type { SalePayment } from "../sale/saleLogic";

export type Direction = "in" | "out";

/** The fee: a share of the price in hundredths of a percent (2000 is 20%), or an amount per card. Left out, like every
 * amount of a sale, for someone who may not see what we earn (#582). */
export interface Fee {
  fee_basis_points?: number | null;
  fee_per_card_cents?: number | null;
}

export interface Terms extends Fee {
  reach: string;
  due_date: string | null;
  notes: string;
}

/** `owner_cents` is the part of whoever owns the card: theirs when it is in, ours when it is out. */
export interface ConsignedSale {
  sale_item_id: number;
  sold_date: string;
  price_cents?: number;
  refunded_cents?: number;
  fee_cents?: number;
  owner_cents?: number;
}

export interface ConsignedCard {
  card_id: number;
  serial: string;
  description: string;
  /** "open" is still to be sold; "waiting" is sold on Whatnot, before its payout is booked. */
  state: "open" | "sold" | "waiting" | "back" | "lost";
  listed_price_cents: number | null;
  lowest_price_cents: number | null;
  ended_date: string | null;
  lost_owed_cents?: number;
  sold: ConsignedSale[];
}

/** Their cards kept by count. The prices are after refunds, and `owner_cents` is the owner's part. */
export interface TheirPile {
  id: number;
  name: string;
  asking_price_cents: number | null;
  left: number;
  sold: number;
  price_cents?: number;
  owner_cents?: number;
  given_back: number;
  lost: number;
  /** What we owe for the ones we lost. */
  lost_owed_cents?: number;
}

export interface Consignment extends Terms {
  id: number;
  direction: Direction;
  contact_id: number;
  name: string;
  start_date: string;
  cards: ConsignedCard[];
  piles?: TheirPile[];
}

export interface Balance {
  contact_id: number;
  direction: Direction;
  open_cents?: number;
}

export interface Payment {
  id: number;
  contact_id: number;
  direction: Direction;
  paid_date: string;
  /** Below zero: it went back, because too much was paid. */
  amount_cents?: number;
  payment_method: string;
}

export interface ConsignmentPage {
  consignments: Consignment[];
  balances: Balance[];
  payments: Payment[];
}

/** Serials that were Listed, so someone has to end their eBay listing by hand. */
export interface Changed {
  maybe_on_ebay: string[];
}

export type PaymentMethod = SalePayment | "bank";

const PATH = "/api/consignments";

export const loadConsignments = () => getJson<ConsignmentPage>(PATH);

export interface NewDeal extends Terms {
  name: string;
  start_date: string;
}

export interface NewPile {
  name: string;
  cards: number;
  asking_price_cents: number | null;
}

export const takeIn = (
  deal: NewDeal,
  cards: { description: string; lowest_price_cents: number | null }[],
  piles: NewPile[],
) => postJson<Changed>(`${PATH}/in`, { ...deal, cards, piles });

export const handOver = (deal: NewDeal, cards: { card_id: number; lowest_price_cents: number | null }[]) =>
  postJson<Changed>(`${PATH}/out`, { ...deal, cards });

export const changeTerms = (id: number, terms: Terms) => putJson<Changed>(`${PATH}/${id}`, terms);

export const giveBack = (id: number, cardIds: number[], day: string) =>
  postJson<Changed>(`${PATH}/${id}/back`, { card_ids: cardIds, back_date: day });

export const markLost = (id: number, cardId: number, owedCents: number, day: string, postNow: boolean) =>
  postJson<Changed>(`${PATH}/${id}/lost`, {
    card_id: cardId,
    owed_cents: owedCents,
    entry_date: day,
    post_now: postNow,
  });

export const soldBySeller = (
  id: number,
  sale: { card_id: number; sale_date: string; price_cents: number; fee_cents: number | null },
  postNow: boolean,
) => postJson<Changed>(`${PATH}/${id}/sold`, { ...sale, post_now: postNow });

export const recordPayment = (
  payment: Omit<Payment, "id" | "payment_method"> & { payment_method: PaymentMethod; is_back: boolean },
  postNow: boolean,
) => postJson(`${PATH}/payments`, { ...payment, post_now: postNow });
