/**
 * The card list: GET /api/inventory/cards?status&search&limit&offset (backend/cardlot/routes/inventory.py).
 * `status` repeats (?status=hold&status=listed); `search` matches the serial or the description, ignoring case.
 */

import { getJson, putJson } from "../../../lib/apiClient";
import type { CardRecord } from "./cardEditLogic";

export type CardStatus = "hold" | "listed" | "at_grader" | "sold" | "lost";

export interface CardRow {
  id: number;
  serial: string;
  description: string;
  status: CardStatus;
  cost_cents: number;
  group_count: number;
}

export interface CardQuery {
  statuses: CardStatus[];
  search: string;
  limit: number;
}

export function cardsPath(query: CardQuery): string {
  const params = new URLSearchParams();
  for (const status of query.statuses) params.append("status", status);
  if (query.search.trim()) params.set("search", query.search.trim());
  params.set("limit", String(query.limit));
  return `/api/inventory/cards?${params.toString()}`;
}

export function loadCards(query: CardQuery): Promise<CardRow[]> {
  return getJson<CardRow[]>(cardsPath(query));
}

export function loadCard(cardId: number): Promise<CardRecord> {
  return getJson<CardRecord>(`/api/inventory/cards/${cardId}`);
}

/**
 * Saves the changed fields. BACKEND (issue #49): PUT /api/inventory/cards/:id does not exist yet, so the screen
 * does not call it until `CARD_EDIT_READY` in CardDetails.tsx is turned on.
 */
export function saveCard(cardId: number, body: Record<string, string | number | null>): Promise<CardRecord> {
  return putJson<CardRecord>(`/api/inventory/cards/${cardId}`, body);
}
