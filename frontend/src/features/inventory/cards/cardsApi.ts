/**
 * The card list: GET /api/inventory/cards (backend/cardlot/routes/inventory.py). The server searches, filters and
 * sorts, so it covers every card. `status` repeats (?status=hold&status=listed); each word of `search` must be in the
 * serial, title, lot, player or an extra field, ignoring case.
 * The `X-Total-Count` header says how many cards match in all.
 */

import { getJson, getPage, patchJson, postJson, putJson } from "../../../lib/apiClient";
import type { BulkChanges, Conflict } from "./bulkEditLogic";
import type { CardChanges, CardRecord } from "./cardEditLogic";
import type { CardFacts, FlagFact, TextFact } from "./cardFacts";
import type { CardKind } from "./kinds";
import { NO_FILTERS } from "./cardTableLogic";

export type CardStatus = "hold" | "listed" | "at_grader" | "with_seller" | "sold" | "lost" | "given_away";

/** Someone else's card that we sell ("in"), or one of ours that someone else sells ("out"), with the fee agreed. */
export interface CardConsignment {
  direction: "in" | "out";
  name: string;
  /** Both left out for someone who may not see what we earn (#582). */
  fee_basis_points?: number | null;
  fee_per_card_cents?: number | null;
}

/** One row of the card table: everything `CardOut` sends. */
export interface CardRow extends Partial<CardFacts> {
  id: number;
  serial: string;
  description: string;
  status: CardStatus;
  /** Left out for someone who may not see it (#582). */
  cost_cents?: number;
  group_count: number;
  lot: string;
  purchase_date: string | null;
  listed_price_cents: number | null;
  consignment?: CardConsignment | null;
  /** The least its owner takes for it. */
  lowest_price_cents?: number | null;
  /** What a person saw it last sell for, typed in for Sabo. */
  seen_sold_price_cents?: number | null;
  listed_date: string | null;
  /** Left out: a sports card. */
  kind?: CardKind;
  sport: string;
  assigned_to: string;
  location: string;
  times_shown: number;
  /** The card's eBay listing, kept once it is listed (#228). Empty when it has none. */
  ebay_item_id?: string;
  ebay_url?: string;
  /** "Auction, ends Sunday 8:00 PM", or "" when it's simply for sale at a fixed price. */
  ebay_how?: string;
  /** The card show it came in or went out at, while that show isn't in the books yet. */
  show_to_wrap_up?: string;
  /** The buyer whose payment it waits for (#272). Empty when it isn't in a waiting sale. */
  waiting_for?: string;
  has_front_photo?: boolean;
  /** The name of the spreadsheet import it came in with (#481), or "". */
  came_in_with?: string;
  sold_on_ebay?: boolean;
  /** Columns of someone's own spreadsheet that have no field here (#433): their heading and their words. */
  extra_fields?: Record<string, string>;
}

/** Only for pages that nobody opens without `see_cost`, where every card has its cost. */
export const costOfCard = (card: { cost_cents?: number }): number => card.cost_cents ?? 0;

/** The columns the server can sort by (CardSort in backend/cardlot/services/card_search.py). */
export type SortKey =
  | "serial"
  | "description"
  | "status"
  | "cost_cents"
  | "kind"
  | "sport"
  | "lot"
  | "assigned_to"
  | "purchase_date"
  | "listed_price_cents"
  | "listed_date"
  | "days_in_stock"
  | "location"
  | "times_shown"
  | Exclude<TextFact, "print_run" | "cert_number" | "condition" | "notes" | "graded_answer" | "numbered_answer">
  | FlagFact;

export interface Sort {
  key: SortKey;
  ascending: boolean;
}

/** Filters that take several values: any one may match, and "" means the cards where it isn't filled in. */
export type ListFilter =
  | "kind"
  | "sport"
  | "lot"
  | "assigned_to"
  | "location"
  | "came_in_with"
  | Exclude<TextFact, "print_run" | "cert_number" | "condition" | "notes" | "graded_answer" | "numbered_answer">;
/** Yes, no, or null for any. "numbered" is a card with a print run, such as /299. */
export type FlagFilter = FlagFact | "numbered";

/** The filter panel. Every filter that is set must match; null and [] are not set. */
export type CardFilters = Record<ListFilter, string[]> &
  Record<FlagFilter, boolean | null> & {
    cost_min_cents: number | null;
    cost_max_cents: number | null;
    listed_price_min_cents: number | null;
    listed_price_max_cents: number | null;
    purchased_from: string | null;
    purchased_to: string | null;
    listed_from: string | null;
    listed_to: string | null;
    /** The name of an extra field. Alone: the cards that have it. */
    extra_field: string | null;
    /** Words in that extra field, or in any when no name is picked. */
    extra_contains: string | null;
  };

/** Only the cards one of Sabo's watches means, or those of one purchase among them (#264). Never saved. */
export interface SaboCards {
  watch: string;
  /** With `lot`: one purchase, by the day it was bought. */
  bought?: string;
  lot?: string;
  /** What to call them, when it isn't the watch's own name. */
  words?: string;
}

export interface CardQuery {
  statuses: CardStatus[];
  search: string;
  filters: CardFilters;
  sort: Sort;
  limit: number;
  only?: SaboCards | null;
}

/** What the filter panel offers: the values cards have now. */
export interface FilterChoices {
  kinds?: string[];
  languages?: string[];
  sports: string[];
  lots: string[];
  assigned_to: string[];
  locations: string[];
  players: string[];
  teams: string[];
  years: string[];
  manufacturers: string[];
  set_names: string[];
  card_numbers: string[];
  insert_names: string[];
  variations: string[];
  graders: string[];
  grades: string[];
  /** The names of the spreadsheet imports that cards came in with (#481). */
  imports?: string[];
  /** The names of the extra fields that cards have. */
  extra_fields?: string[];
}

/** The most cards the server sends at once (MAX_CARDS_PER_PAGE in backend/cardlot/routes/inventory.py). */
const MAX_PER_REQUEST = 500;

export function cardsPath(query: CardQuery, offset = 0): string {
  const params = new URLSearchParams();
  for (const status of query.statuses) params.append("status", status);
  if (query.search.trim()) params.set("search", query.search.trim());
  for (const [name, value] of Object.entries(query.filters)) {
    if (Array.isArray(value)) value.forEach((each) => params.append(name, each));
    else if (value !== null) params.set(name, String(value));
  }
  if (query.only) {
    params.set("watch", query.only.watch);
    if (query.only.bought) {
      params.set("watch_bought", query.only.bought);
      params.set("watch_lot", query.only.lot ?? "");
    }
  }
  params.set("sort", query.sort.key);
  if (!query.sort.ascending) params.set("descending", "true");
  params.set("limit", String(Math.min(MAX_PER_REQUEST, query.limit - offset)));
  if (offset > 0) params.set("offset", String(offset));
  return `/api/inventory/cards?${params.toString()}`;
}

export interface CardList {
  items: CardRow[];
  /** How many rows match in all (for "Showing 100 of 431"). */
  total: number | null;
  /** What they add up to, where a group counts as all its cards. */
  totalCards?: number | null;
  totalCostCents?: number | null;
}

/** The first `limit` cards that match, and the totals of all that do. */
export async function loadCards(query: CardQuery): Promise<CardList> {
  const items: CardRow[] = [];
  let totals: Omit<CardList, "items"> = { total: null };
  for (let offset = 0; offset < query.limit; offset += MAX_PER_REQUEST) {
    const page = await getPage<CardRow>(cardsPath(query, offset));
    const { items: more, ...found } = page;
    items.push(...more);
    totals = found;
    if (page.items.length < MAX_PER_REQUEST) break;
  }
  return { items, ...totals };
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

/** By its id or its serial, for a list that only has one of them. */
export function findCard(idOrSerial: number | string): Promise<CardRecord> {
  const id = Number(idOrSerial);
  return Number.isInteger(id) ? loadCard(id) : loadCardBySerial(String(idOrSerial));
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

/** Marks a card listed on eBay's own site by hand, from the finished listing's link (#228). */
export function markListedByHand(cardId: number, link: string, cents: number): Promise<Partial<CardRecord>> {
  const body = { link, price_cents: cents };
  return postJson<Partial<CardRecord>>(`/api/sabo/cards/${cardId}/listed-by-hand`, body);
}

/** A person saw on eBay that this card sold there: it is locked until the payout books it (#231). */
export function markSoldOnEbay(cardId: number, orderNumber: string): Promise<Partial<CardRecord>> {
  return postJson<Partial<CardRecord>>(`/api/sabo/cards/${cardId}/sold-on-ebay`, { order_number: orderNumber });
}

/** That eBay order was cancelled, or its number was wrong: the card is free again. */
export function freeFromEbayOrder(cardId: number): Promise<Partial<CardRecord>> {
  return postJson<Partial<CardRecord>>(`/api/sabo/cards/${cardId}/ebay-order-cancelled`, {});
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
  /** As on a CardRecord. */
  ebay_price_problems?: string[];
}

/** All the cards or none: the server refuses the lot, naming the cards, if any one can't change (#147).
 * `agreed` is what a new graded or numbered answer (#483) or a new sport (#484) rules out and a person agreed to clear.
 * The server refuses when a card holds anything else by now. */
export function bulkEdit(cardIds: number[], changes: BulkChanges, agreed: Conflict[] = []): Promise<BulkResult> {
  const clear = Object.fromEntries(agreed.map(({ id, held }) => [id, held]));
  const body = { card_ids: cardIds, changes, ...(agreed.length ? { clear } : {}) };
  return patchJson<BulkResult>("/api/inventory/cards/bulk", body);
}

/** Puts back each card's own old values; refused, with nothing changed, if any card was changed since. */
export function bulkUndo(items: BulkUndoItem[]): Promise<BulkResult> {
  return postJson<BulkResult>("/api/inventory/cards/bulk/undo", { items });
}
