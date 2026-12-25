/**
 * Sends a trade to the backend: POST /api/bookkeeping/events/trade.
 * Field names follow `TradeIn` in backend/cardlot/routes/events.py.
 */

import { postJson } from "../../../lib/apiClient";
import { parseCount, parseDollarsToCents, type PaymentMethod } from "../purchase/purchaseLogic";
import { cashOnTopCents, type TradeInput } from "./tradeLogic";

const TRADE_PATH = "/api/bookkeeping/events/trade";

export interface TradeRequest {
  /** As on a purchase: the form's own id, so saving again after a lost answer books nothing twice. */
  client_id?: string;
  entry_date: string;
  reference: string;
  post_now: boolean;
  cards_out: { card_id: number; credit_cents: number }[];
  cards_in: { description: string; price_cents: number; group_count: number }[];
  /** The cash on top: only one of the two is above zero. */
  cash_paid_cents: number;
  cash_received_cents: number;
  cash_method: PaymentMethod;
  to_reseller: boolean;
  /** A contact's id. Always null: the screen takes the store as text. */
  store_id: number | null;
}

export interface TradeForm extends TradeInput {
  clientId?: string;
  entryDate: string;
  reference: string;
}

/** The cards and the cash as the server takes them, also for a trade at a card show. */
export function tradedCards(trade: TradeInput) {
  const cash = cashOnTopCents(trade) ?? 0;
  return {
    cards_out: trade.cardsOut.map(({ card, credit }) => ({
      card_id: card.id,
      credit_cents: parseDollarsToCents(credit) ?? 0,
    })),
    cards_in: trade.cardsIn.map((card) => ({
      description: card.description.trim(),
      price_cents: parseDollarsToCents(card.price) ?? 0,
      group_count: parseCount(card.count) ?? 1,
    })),
    cash_paid_cents: Math.max(cash, 0),
    cash_received_cents: Math.max(-cash, 0),
  };
}

/** Builds the body. `postNow` is for the approver: anyone else's trade waits as a draft. */
export function buildTradeRequest(form: TradeForm, postNow: boolean): TradeRequest {
  return {
    client_id: form.clientId,
    entry_date: form.entryDate,
    reference: form.reference.trim(),
    post_now: postNow,
    ...tradedCards(form),
    cash_method: form.cashMethod,
    to_reseller: form.toReseller ?? false,
    store_id: null,
  };
}

export interface TradeResponse {
  /** The new cards that came in. */
  cards: { id: number }[];
}

export function postTrade(request: TradeRequest): Promise<TradeResponse> {
  return postJson<TradeResponse>(TRADE_PATH, request);
}
