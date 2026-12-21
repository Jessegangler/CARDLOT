/**
 * The card list: GET /api/inventory/cards?status&search&limit&offset (backend/cardlot/routes/inventory.py).
 * `status` repeats (?status=hold&status=listed); `search` matches the serial or the description, ignoring case.
 * The `X-Total-Count` header says how many cards match in all.
 */

import { getJson, getPage, putJson } from "../../../lib/apiClient";
import type { CardRecord } from "./cardEditLogic";

export type CardStatus = "hold" | "listed" | "at_grader" | "sold" | "lost";

/** One row of the card table: everything `CardOut` sends. */
export interface CardRow {
  id: number;
  serial: string;
  description: string;
  status: CardStatus;
  cost_cents: number;
  group_count: number;
  lot: string;
  purchase_date: string | null;
  listed_price_cents: number | null;
  listed_date: string | null;
  sport: string;
  assigned_to: string;
  location: string;
  times_shown: number;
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

/** A page of cards and how many match in all (for "Showing 100 of 431"). */
export function loadCards(query: CardQuery): Promise<{ items: CardRow[]; total: number | null }> {
  return getPage<CardRow>(cardsPath(query));
}

/** A card title that matches the search box so far, and how many cards have that title. */
export interface TitleSuggestion {
  title: string;
  cards: number;
}

export function titleSuggestionsPath(search: string, statuses: CardStatus[]): string {
  const params = new URLSearchParams({ search: search.trim() });
  for (const status of statuses) params.append("status", status);
  return `/api/inventory/cards/title-suggestions?${params.toString()}`;
}

/** The best matching titles, best first. */
export function loadTitleSuggestions(search: string, statuses: CardStatus[]): Promise<TitleSuggestion[]> {
  return getJson<TitleSuggestion[]>(titleSuggestionsPath(search, statuses));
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
