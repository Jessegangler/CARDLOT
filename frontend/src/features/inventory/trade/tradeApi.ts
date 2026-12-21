/**
 * Sends a trade to the backend: POST /api/bookkeeping/events/trade.
 * Field names follow `TradeIn` in backend/cardlot/routes/events.py.
 * BACKEND: the server wants each outgoing card's `card_id`, but the screen only knows the serial number. There is no
 * endpoint yet to look a card up by serial (or to list our cards), so `cardIdsBySerial` cannot be filled from the
 * server and Save stays off. See the issue linked in the PR.
 */

import { postJson } from "../../../lib/apiClient";
import { parseCount, parseDollarsToCents } from "../purchase/purchaseLogic";
import { normaliseSerial, type TradeInput } from "./tradeLogic";

const TRADE_PATH = "/api/bookkeeping/events/trade";

export interface TradeRequest {
  entry_date: string;
  reference: string;
  post_now: boolean;
  cards_out: { card_id: number; credit_cents: number }[];
  cards_in: { description: string; price_cents: number; group_count: number }[];
  cash_paid_cents: number;
  /** BACKEND: the store is typed as text; a contacts lookup is needed before this can be set. */
  store_id: number | null;
}

export interface TradeForm extends TradeInput {
  entryDate: string;
  reference: string;
}

/** Builds the body. Throws if an outgoing card's id is unknown, so a half-filled body is never sent. */
export function buildTradeRequest(form: TradeForm, cardIdsBySerial: Map<string, number>): TradeRequest {
  return {
    entry_date: form.entryDate,
    reference: form.reference.trim(),
    post_now: false,
    cards_out: form.cardsOut.map((card) => {
      const serial = normaliseSerial(card.serial);
      const cardId = cardIdsBySerial.get(serial);
      if (cardId === undefined) throw new Error(`No card ${serial} in the books.`);
      return { card_id: cardId, credit_cents: parseDollarsToCents(card.credit) ?? 0 };
    }),
    cards_in: form.cardsIn.map((card) => ({
      description: card.description.trim(),
      price_cents: parseDollarsToCents(card.price) ?? 0,
      group_count: parseCount(card.count) ?? 1,
    })),
    cash_paid_cents: parseDollarsToCents(form.cashPaid) ?? 0,
    store_id: null,
  };
}

export function postTrade(request: TradeRequest): Promise<unknown> {
  return postJson(TRADE_PATH, request);
}
