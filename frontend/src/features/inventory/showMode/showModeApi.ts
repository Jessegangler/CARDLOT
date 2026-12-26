/**
 * Show mode requests (backend/cardlot/routes/card_shows.py). Every change answers with the whole show. Ids are made on
 * the device, so a request that is sent twice counts once.
 */

import { deleteJson, getJson, postJson, putJson } from "../../../lib/apiClient";
import type { CardRow } from "../cards/cardsApi";
import type { PartnerName, PaymentMethod, PersonalPaymentChoice } from "../purchase/purchaseLogic";
import type { tradedCards } from "../trade/tradeApi";
import type { PileId } from "../lowValue/lowValueApi";
import type { OpenShow, ShowPayment } from "./showModeLogic";

const SHOWS = "/api/card-shows";

/** Without a `card_id` it is `count` cards from a low-value pile, or one that isn't in CARDLOT. */
export interface SaleLineIn {
  card_id: number | null;
  /** The pile's, when it has a name. */
  pile_id: PileId;
  count: number;
  description: string;
  /** What the buyer pays for it, when the seller set it. */
  paid_cents: number | null;
}

export interface SaleIn {
  client_id: string;
  payment_method: ShowPayment;
  /** The price as typed. The server takes the tax out or puts it on top, and splits the rest over the cards. */
  total_cents: number;
  cards: SaleLineIn[];
  buyer: string;
  /** What the card reader or app keeps, or null. */
  fee_cents: number | null;
}

/** A sale an older CARDLOT kept in the browser, with the tax on top of its price. */
export interface LoggedSaleIn {
  client_id: string;
  payment_method: ShowPayment;
  cards: { card_id: number; price_cents: number }[];
}

/** Everything bought from one person. */
export interface BuyIn {
  client_id: string;
  vendor: string;
  /** What we pay for all of it. A card without a price shares what is left. */
  total_cents: number;
  cards: { description: string; price_cents: number | null }[];
  /** Small cards for the low-value pile. A buy of its own, without `cards`. */
  pile_count: number;
  payment: { method: PaymentMethod; partner: PartnerName | null; personal_choice: PersonalPaymentChoice };
  /** "" for a single card. */
  lot: string;
}

/** A buy an older CARDLOT booked while the show was kept in the browser. */
export interface BookedBuyIn {
  client_id: string;
  vendor: string;
  description: string;
  price_cents: number;
  entry_id: number;
  card_id: number | null;
}

export interface ShowIn {
  client_id: string;
  name: string;
  show_date: string;
  start_cash_cents: number;
  /** Only for a show that was kept in the browser: what was already logged and booked. */
  sales?: LoggedSaleIn[];
  buys?: BookedBuyIn[];
}

export function findCard(serial: string): Promise<CardRow> {
  return getJson<CardRow>(`/api/inventory/cards/by-serial/${encodeURIComponent(serial.trim().toUpperCase())}`);
}

/** The show that is open now, on any device, or null. */
export function loadOpenShow(): Promise<OpenShow | null> {
  return getJson<OpenShow | null>(`${SHOWS}/open`);
}

/** For a sale someone forgot. The cash is counted again at the next closing. */
export function openAgain(showId: number): Promise<OpenShow> {
  return postJson<OpenShow>(`${SHOWS}/${showId}/open-again`, {});
}

export function openShow(show: ShowIn): Promise<OpenShow> {
  return postJson<OpenShow>(SHOWS, show);
}

/** Books the sale at once and marks its cards sold. */
export function bookSale(showId: number, sale: SaleIn): Promise<OpenShow> {
  return postJson<OpenShow>(`${SHOWS}/${showId}/sales`, sale);
}

/** Books the corrected sale in the place of the one with `clientId`, which stays as it is until this is saved. */
export function changeSale(showId: number, clientId: string, sale: SaleIn): Promise<OpenShow> {
  return putJson<OpenShow>(`${SHOWS}/${showId}/sales/${encodeURIComponent(clientId)}`, sale);
}

/** Takes the sale out of the books and puts its cards back. */
export function undoSale(showId: number, clientId: string): Promise<OpenShow> {
  return deleteJson<OpenShow>(`${SHOWS}/${showId}/sales/${encodeURIComponent(clientId)}`);
}

/** Books everything bought from one person at once, and puts the cards in the inventory. */
export function bookBuy(showId: number, buy: BuyIn): Promise<OpenShow> {
  return postJson<OpenShow>(`${SHOWS}/${showId}/buys`, buy);
}

export type TradeIn = ReturnType<typeof tradedCards> & { client_id: string; vendor: string; lot: string };

/** Books our cards for theirs at once, with any cash on top out of the box. */
export function bookTrade(showId: number, trade: TradeIn): Promise<OpenShow> {
  return postJson<OpenShow>(`${SHOWS}/${showId}/trades`, trade);
}

export function changeBuy(showId: number, clientId: string, buy: BuyIn): Promise<OpenShow> {
  return putJson<OpenShow>(`${SHOWS}/${showId}/buys/${encodeURIComponent(clientId)}`, buy);
}

export function changeTrade(showId: number, clientId: string, trade: TradeIn): Promise<OpenShow> {
  return putJson<OpenShow>(`${SHOWS}/${showId}/trades/${encodeURIComponent(clientId)}`, trade);
}

/** Takes the buy or trade out of the books, and its cards out of the inventory. Our traded cards come back. */
export function undoBuy(showId: number, clientId: string): Promise<OpenShow> {
  return deleteJson<OpenShow>(`${SHOWS}/${showId}/buys/${encodeURIComponent(clientId)}`);
}

/** Books the cash count. The sales are in the books already. */
export function closeShow(showId: number, countedCashCents: number | null): Promise<OpenShow> {
  return postJson<OpenShow>(`${SHOWS}/${showId}/close`, { counted_cash_cents: countedCashCents });
}
