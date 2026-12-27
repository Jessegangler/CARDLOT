/** Opening a sealed box or pack (#436): its cost goes to the cards that came out (backend services/opening.py). */

import { deleteJson, getJson, postJson } from "../../../lib/apiClient";
import type { PurchaseRequestCard } from "../purchase/purchaseApi";
import type { CardRecord } from "./cardEditLogic";

export interface Opening {
  id: number;
  opened_on: string;
  /** Not there for someone who may not see costs. */
  cost_cents?: number;
  /** A group counts as all its cards. */
  cards: number;
  /** Why it can't be undone any more, or "". */
  why_not: string;
}

export interface Opened {
  box: CardRecord;
  cards: { id: number; serial: string }[];
}

export const openSealed = (cardId: number, openedOn: string, cards: PurchaseRequestCard[]) =>
  postJson<Opened>(`/api/inventory/cards/${cardId}/open`, { opened_on: openedOn, cards });
export const loadOpenings = (cardId: number) => getJson<Opening[]>(`/api/inventory/cards/${cardId}/openings`);
export const undoOpening = (openingId: number) => deleteJson<CardRecord>(`/api/inventory/openings/${openingId}`);
