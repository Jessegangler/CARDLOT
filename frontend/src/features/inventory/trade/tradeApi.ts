/**
 * Sends a trade to the backend: POST /api/bookkeeping/events/trade.
 * Field names follow `TradeIn` in backend/cardlot/routes/events.py.
 * The server wants each outgoing card's `card_id`; the screen knows the serial number, so each serial is looked up
 * first with GET /api/inventory/cards/by-serial/{serial}.
 */

import { getJson, postJson } from "../../../lib/apiClient";
import { parseCount, parseDollarsToCents } from "../purchase/purchaseLogic";
import { normaliseSerial, type TradeInput } from "./tradeLogic";

const TRADE_PATH = "/api/bookkeeping/events/trade";
const CARD_BY_SERIAL_PATH = "/api/inventory/cards/by-serial/";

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

/** Looks up every outgoing serial. A serial the server does not know throws its "No card with serial ..." message. */
export async function lookUpCardIds(serials: string[]): Promise<Map<string, number>> {
  const ids = new Map<string, number>();
  for (const serial of serials.map(normaliseSerial)) {
    const card = await getJson<{ id: number }>(CARD_BY_SERIAL_PATH + encodeURIComponent(serial));
    ids.set(serial, card.id);
  }
  return ids;
}

export interface TradeResponse {
  /** The new cards that came in. */
  cards: { id: number }[];
}

export function postTrade(request: TradeRequest): Promise<TradeResponse> {
  return postJson<TradeResponse>(TRADE_PATH, request);
}
