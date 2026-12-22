/**
 * Show mode requests (backend/cardlot/routes/card_shows.py). Every change answers with the whole show. Ids are made on
 * the device, so a request that is sent twice counts once.
 * Every sale has Michigan's 6% inside its price: we only sell at shows in Michigan.
 */

import { deleteJson, getJson, postJson } from "../../../lib/apiClient";
import type { CardRow } from "../cards/cardsApi";
import type { PartnerName, PaymentMethod, PersonalPaymentChoice } from "../purchase/purchaseLogic";
import type { tradedCards } from "../trade/tradeApi";
import type { OpenShow, ShowPayment, ShowResult, WaitingShow } from "./showModeLogic";

const SHOWS = "/api/card-shows";

/** Without a `card_id` it is `count` cards from the low-value pile, or one that isn't in CARDLOT. */
export interface SaleLineIn {
  card_id: number | null;
  count: number;
  description: string;
  /** What the buyer pays for it, when the seller set it. */
  paid_cents: number | null;
}

export interface SaleIn {
  client_id: string;
  payment_method: ShowPayment;
  /** What the buyer hands over. The server takes the tax out and splits the rest over the cards. */
  total_cents: number;
  cards: SaleLineIn[];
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

/** The show that was closed last, and what it made. Null once another one is opened. */
export function loadLastShow(): Promise<ShowResult | null> {
  return getJson<ShowResult | null>(`${SHOWS}/last`);
}

/** The closed shows with entries that wait for Jesse. */
export function loadWaiting(): Promise<WaitingShow[]> {
  return getJson<WaitingShow[]>(`${SHOWS}/waiting`);
}

/** Posts everything of one show that waits. Answers with the shows that still have something. Only Jesse may. */
export function postAll(showId: number): Promise<WaitingShow[]> {
  return postJson<WaitingShow[]>(`${SHOWS}/${showId}/post-all`, {});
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

/** Takes the buy or trade out of the books, and its cards out of the inventory. Our traded cards come back. */
export function undoBuy(showId: number, clientId: string): Promise<OpenShow> {
  return deleteJson<OpenShow>(`${SHOWS}/${showId}/buys/${encodeURIComponent(clientId)}`);
}

/** Books the cash count. The sales are in the books already. */
export function closeShow(showId: number, countedCashCents: number): Promise<OpenShow> {
  return postJson<OpenShow>(`${SHOWS}/${showId}/close`, { counted_cash_cents: countedCashCents });
}
