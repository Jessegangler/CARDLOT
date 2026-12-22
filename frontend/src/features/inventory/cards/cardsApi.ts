/**
 * The card list: GET /api/inventory/cards (backend/cardlot/routes/inventory.py). The server searches, filters and
 * sorts, so it covers every card. `status` repeats (?status=hold&status=listed); each word of `search` must be in the
 * serial, title or lot, ignoring case.
 * The `X-Total-Count` header says how many cards match in all.
 */

import { getJson, getPage, patchJson, postJson, putJson } from "../../../lib/apiClient";
import type { BulkChanges } from "./bulkEditLogic";
import type { CardChanges, CardRecord } from "./cardEditLogic";
import { NO_FILTERS } from "./cardTableLogic";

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

export type SortKey =
  | "serial"
  | "description"
  | "status"
  | "cost_cents"
  | "sport"
  | "lot"
  | "assigned_to"
  | "purchase_date"
  | "listed_price_cents"
  | "days_in_stock"
  | "location";

export interface Sort {
  key: SortKey;
  ascending: boolean;
}

/** The filter panel. In the drop-downs null means any, and "" means the cards where it isn't filled in. */
export interface CardFilters {
  sport: string | null;
  lot: string | null;
  assigned_to: string | null;
  location: string | null;
  cost_min_cents: number | null;
  cost_max_cents: number | null;
  listed_price_min_cents: number | null;
  listed_price_max_cents: number | null;
  purchased_from: string | null;
  purchased_to: string | null;
}

export interface CardQuery {
  statuses: CardStatus[];
  search: string;
  filters: CardFilters;
  sort: Sort;
  limit: number;
}

/** What the filter drop-downs offer: the values cards have now. */
export interface FilterChoices {
  sports: string[];
  lots: string[];
  assigned_to: string[];
  locations: string[];
}

/** The most cards the server sends at once (MAX_CARDS_PER_PAGE in backend/cardlot/routes/inventory.py). */
const MAX_PER_REQUEST = 500;

export function cardsPath(query: CardQuery, offset = 0): string {
  const params = new URLSearchParams();
  for (const status of query.statuses) params.append("status", status);
  if (query.search.trim()) params.set("search", query.search.trim());
  for (const [name, value] of Object.entries(query.filters)) {
    if (value !== null) params.set(name, String(value));
  }
  params.set("sort", query.sort.key);
  if (!query.sort.ascending) params.set("descending", "true");
  params.set("limit", String(Math.min(MAX_PER_REQUEST, query.limit - offset)));
  if (offset > 0) params.set("offset", String(offset));
  return `/api/inventory/cards?${params.toString()}`;
}

/** The first `limit` cards that match, and how many match in all (for "Showing 100 of 431"). */
export async function loadCards(query: CardQuery): Promise<{ items: CardRow[]; total: number | null }> {
  const items: CardRow[] = [];
  let total: number | null = null;
  for (let offset = 0; offset < query.limit; offset += MAX_PER_REQUEST) {
    const page = await getPage<CardRow>(cardsPath(query, offset));
    items.push(...page.items);
    total = page.total;
    if (page.items.length < MAX_PER_REQUEST) break;
  }
  return { items, total };
}

export function loadFilterChoices(): Promise<FilterChoices> {
  return getJson<FilterChoices>("/api/inventory/cards/filter-choices");
}

/** A card title that matches the search box so far, and how many cards have that title. */
export interface TitleSuggestion {
  title: string;
  cards: number;
}

export function titleSuggestionsPath(search: string, statuses: CardStatus[], limit?: number): string {
  const params = new URLSearchParams({ search: search.trim() });
  for (const status of statuses) params.append("status", status);
  if (limit) params.set("limit", String(limit));
  return `/api/inventory/cards/title-suggestions?${params.toString()}`;
}

/** The best matching titles, best first: the server's usual few, or up to `limit`. */
export function loadTitleSuggestions(
  search: string,
  statuses: CardStatus[],
  limit?: number,
): Promise<TitleSuggestion[]> {
  return getJson<TitleSuggestion[]>(titleSuggestionsPath(search, statuses, limit));
}

/** How many cards there are, and how many of them were sold in the app. */
export interface InventoryContents {
  cards: number;
  sold_in_app: number;
}

export function loadContents(): Promise<InventoryContents> {
  return getJson<InventoryContents>("/api/inventory/contents");
}

export function loadCard(cardId: number): Promise<CardRecord> {
  return getJson<CardRecord>(`/api/inventory/cards/${cardId}`);
}

export function loadCardBySerial(serial: string): Promise<CardRecord> {
  return getJson<CardRecord>(`/api/inventory/cards/by-serial/${encodeURIComponent(serial)}`);
}

/** How many cards have this player's name in the title, whatever their status. */
export async function countPlayerCards(player: string): Promise<number | null> {
  return (
    await loadCards({
      statuses: [],
      search: player,
      filters: NO_FILTERS,
      sort: { key: "serial", ascending: true },
      limit: 1,
    })
  ).total;
}

/** Saves the changed fields. With `sport_for_player`, the new sport goes on all of that player's cards too. */
export function saveCard(cardId: number, body: CardChanges): Promise<CardRecord> {
  return putJson<CardRecord>(`/api/inventory/cards/${cardId}`, body);
}

/** Puts cards that are already saved in a lot. */
export async function putInLot(cardIds: number[], lot: string): Promise<void> {
  for (const cardId of cardIds) await saveCard(cardId, { lot });
}

/** Each card's own old values from a bulk edit, and what it saved, for undo. */
export interface BulkUndoItem {
  id: number;
  old: Record<string, unknown>;
  now: Record<string, unknown>;
}

export interface BulkResult {
  changed: number;
  cards: CardRow[];
  undo: BulkUndoItem[];
}

/** All the cards or none: the server refuses the lot, naming the cards, if any one can't change (#147). */
export function bulkEdit(cardIds: number[], changes: BulkChanges): Promise<BulkResult> {
  return patchJson<BulkResult>("/api/inventory/cards/bulk", { card_ids: cardIds, changes });
}

/** Puts back each card's own old values; refused, with nothing changed, if any card was changed since. */
export function bulkUndo(items: BulkUndoItem[]): Promise<BulkResult> {
  return postJson<BulkResult>("/api/inventory/cards/bulk/undo", { items });
}
