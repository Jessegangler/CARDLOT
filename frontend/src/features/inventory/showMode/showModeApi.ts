/**
 * Show mode requests (backend/cardlot/routes/card_shows.py). Every change answers with the whole show. Ids are made on
 * the device, so a request that is sent twice counts once.
 * BACKEND (B4 B): every buyer is taken as Michigan (the server's default); out-of-state buyers at a show are rare.
 */

import { deleteJson, getJson, postJson } from "../../../lib/apiClient";
import type { OpenShow, ShowPayment } from "./showModeLogic";

const SHOWS = "/api/card-shows";

export interface FoundCard {
  id: number;
  serial: string;
  description: string;
  status: string;
}

export interface SaleIn {
  client_id: string;
  payment_method: ShowPayment;
  cards: { card_id: number; price_cents: number }[];
}

export interface BuyIn {
  client_id: string;
  vendor: string;
  description: string;
  price_cents: number;
  /** "" for the first card from a vendor. */
  lot: string;
}

export interface ShowIn {
  client_id: string;
  name: string;
  show_date: string;
  start_cash_cents: number;
  /** Only for a show that was kept in the browser: what was already logged and booked. */
  sales?: SaleIn[];
  buys?: (Omit<BuyIn, "lot"> & { entry_id: number; card_id: number | null })[];
}

export function findCard(serial: string): Promise<FoundCard> {
  return getJson<FoundCard>(`/api/inventory/cards/by-serial/${encodeURIComponent(serial.trim().toUpperCase())}`);
}

/** The show that is open now, on any device, or null. */
export function loadOpenShow(): Promise<OpenShow | null> {
  return getJson<OpenShow | null>(`${SHOWS}/open`);
}

export function openShow(show: ShowIn): Promise<OpenShow> {
  return postJson<OpenShow>(SHOWS, show);
}

export function logSale(showId: number, sale: SaleIn): Promise<OpenShow> {
  return postJson<OpenShow>(`${SHOWS}/${showId}/sales`, sale);
}

export function removeSale(showId: number, clientId: string): Promise<OpenShow> {
  return deleteJson<OpenShow>(`${SHOWS}/${showId}/sales/${encodeURIComponent(clientId)}`);
}

/** Books one card bought at the show, paid from show cash. */
export function bookBuy(showId: number, buy: BuyIn): Promise<OpenShow> {
  return postJson<OpenShow>(`${SHOWS}/${showId}/buys`, buy);
}

/** All sales and the cash count in one entry, or only the count when nothing was sold. */
export function closeShow(showId: number, countedCashCents: number): Promise<OpenShow> {
  return postJson<OpenShow>(`${SHOWS}/${showId}/close`, { counted_cash_cents: countedCashCents });
}
