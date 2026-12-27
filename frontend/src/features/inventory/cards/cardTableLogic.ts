/** Card database rules: the status views, the filters, and which way a column sorts first. Pure functions. */

import { KIND_WORDS, type CardKind } from "./kinds";
import { uses } from "../../../lib/features";
import { can } from "../../../lib/whoIsIn";
import type {
  CardConsignment,
  CardFilters,
  CardList,
  CardRow,
  CardStatus,
  FilterChoices,
  FlagFilter,
  ListFilter,
  Sort,
  SortKey,
} from "./cardsApi";
import { formatCents } from "../purchase/purchaseLogic";

export const STATUS_LABELS: Record<CardStatus, string> = {
  hold: "Hold",
  listed: "Listed",
  at_grader: "At grader",
  with_seller: "With a seller",
  sold: "Sold",
  lost: "Lost / gone",
  given_away: "Given away",
  opened: "Opened",
};

/**
 * "Sold, waiting for the wrap-up of Novi" while the show it moved at isn't in the books yet. On consignment it says who
 * has our card, or whose card we have.
 */
export function statusLabel(card: {
  status: string;
  show_to_wrap_up?: string;
  waiting_for?: string;
  consignment?: CardConsignment | null;
  sold_on_ebay?: boolean;
}): string {
  if (card.sold_on_ebay) return "Sold on eBay, waiting for payout";
  const { status, show_to_wrap_up: show, consignment } = card;
  if (consignment && status === "with_seller") return `With ${consignment.name}`;
  const label = STATUS_LABELS[status as CardStatus] ?? status;
  if (consignment?.direction === "in" && (status === "hold" || status === "listed"))
    return `${label}, belongs to ${consignment.name}`;
  if (card.waiting_for) return `${label}, waiting for payment from ${card.waiting_for}`;
  return show ? `${label}, waiting for the wrap-up of ${show}` : label;
}

/** The filter chips above the table. "In stock" is Hold plus Listed. */
export const VIEWS: { key: string; label: string; statuses: CardStatus[] }[] = [
  { key: "in_stock", label: "In stock", statuses: ["hold", "listed"] },
  { key: "hold", label: "Hold", statuses: ["hold"] },
  { key: "listed", label: "Listed", statuses: ["listed"] },
  { key: "at_grader", label: "At grader", statuses: ["at_grader"] },
  { key: "with_seller", label: "With a seller", statuses: ["with_seller"] },
  { key: "sold", label: "Sold", statuses: ["sold"] },
  { key: "lost", label: "Lost / gone", statuses: ["lost", "given_away", "opened"] },
  { key: "all", label: "All", statuses: [] },
];

/** The views to pick from: what the business uses (#492), and the open one. */
export const viewsToPick = (open: string) =>
  VIEWS.filter(({ key }) =>
    key === open ? true : key === "at_grader" ? uses("grading") : key !== "with_seller" || uses("consignment"),
  );

const DAY_MS = 24 * 60 * 60 * 1000;

/** Sold, lost, given away or opened: not in stock any more. */
export function isGone(card: { status: CardStatus }): boolean {
  return ["sold", "lost", "given_away", "opened"].includes(card.status);
}

/** Days since the card was bought, for cards still on hand. Sold or lost cards, or no purchase date: null. */
export function daysInStock(card: CardRow, today: Date = new Date()): number | null {
  if (!card.purchase_date || isGone(card)) return null;
  const [year, month, day] = card.purchase_date.split("-").map(Number);
  const bought = Date.UTC(year, month - 1, day);
  const now = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
  return Math.max(0, Math.round((now - bought) / DAY_MS));
}

/** "431 cards", or "Showing 100 of 431 cards". With groups, a row can be many cards: "3 rows, 6 cards". Then the cost. */
export function countLabel(shown: number, list: Omit<CardList, "items"> | null): string {
  const total = list?.total ?? shown;
  const cards = list?.totalCards ?? total;
  const showing = shown === total ? `${total}` : `Showing ${shown} of ${total}`;
  const count = cards === total ? `${showing} card${total === 1 ? "" : "s"}` : `${showing} rows, ${cards} cards`;
  const cost = can("see_cost") ? (list?.totalCostCents ?? null) : null;
  return cost === null ? count : `${count}, ${formatCents(cost)} total cost`;
}

const HIGHEST_FIRST: SortKey[] = [
  "cost_cents",
  "listed_price_cents",
  "listed_date",
  "days_in_stock",
  "purchase_date",
  "times_shown",
  "grade",
  "is_rookie",
  "is_autographed",
  "is_relic",
  "is_color_match",
  "is_number_match",
];

/** Clicking the column already sorted flips it; money, days and dates start highest (newest) first. */
export function nextSort(current: Sort, key: SortKey): Sort {
  if (current.key === key) return { key, ascending: !current.ascending };
  return { key, ascending: !HIGHEST_FIRST.includes(key) };
}

/** Cost per card for a group row ("40 cards, $0.25 each"), or the cost for a single card. Empty when it isn't sent. */
export function costLabel(card: CardRow, format: (cents: number) => string): string {
  if (card.cost_cents === undefined) return "";
  if (card.group_count <= 1) return format(card.cost_cents);
  return `${format(card.cost_cents)} (${card.group_count} cards)`;
}

export const NO_FILTERS: CardFilters = {
  kind: [],
  sport: [],
  lot: [],
  assigned_to: [],
  location: [],
  came_in_with: [],
  player: [],
  team: [],
  year: [],
  manufacturer: [],
  set_name: [],
  card_number: [],
  insert_name: [],
  variation: [],
  grader: [],
  grade: [],
  language: [],
  is_rookie: null,
  is_autographed: null,
  is_relic: null,
  is_color_match: null,
  is_number_match: null,
  numbered: null,
  cost_min_cents: null,
  cost_max_cents: null,
  listed_price_min_cents: null,
  listed_price_max_cents: null,
  purchased_from: null,
  purchased_to: null,
  listed_from: null,
  listed_to: null,
  extra_field: null,
  extra_contains: null,
};

export const NO_CHOICES: FilterChoices = {
  kinds: [],
  sports: [],
  lots: [],
  assigned_to: [],
  locations: [],
  players: [],
  teams: [],
  years: [],
  manufacturers: [],
  set_names: [],
  card_numbers: [],
  insert_names: [],
  variations: [],
  graders: [],
  grades: [],
  languages: [],
  imports: [],
  extra_fields: [],
};

/** The panel's lists, in order, and which choices each one offers. Sport comes first, as buttons. */
export const LIST_FILTERS: { key: ListFilter; label: string; choices: keyof FilterChoices }[] = [
  { key: "sport", label: "Sport", choices: "sports" },
  { key: "kind", label: "What it is", choices: "kinds" },
  { key: "player", label: "Player", choices: "players" },
  { key: "team", label: "Team", choices: "teams" },
  { key: "year", label: "Year", choices: "years" },
  { key: "manufacturer", label: "Brand", choices: "manufacturers" },
  { key: "set_name", label: "Set", choices: "set_names" },
  { key: "insert_name", label: "Insert", choices: "insert_names" },
  { key: "variation", label: "Parallel", choices: "variations" },
  { key: "card_number", label: "Card number", choices: "card_numbers" },
  { key: "grader", label: "Graded by", choices: "graders" },
  { key: "grade", label: "Grade", choices: "grades" },
  { key: "language", label: "Language", choices: "languages" },
  { key: "lot", label: "Lot", choices: "lots" },
  { key: "assigned_to", label: "Assigned to", choices: "assigned_to" },
  { key: "location", label: "Location", choices: "locations" },
  { key: "came_in_with", label: "Came in with", choices: "imports" },
];

/** A picked value as people read it. */
export const choiceWords = (key: ListFilter, value: string): string =>
  key === "kind" ? (KIND_WORDS[value as CardKind] ?? value) : value;

/** Lists that only say something once a card has it: imports, and what isn't a sports card (#436). */
export function isWorthShowing(key: ListFilter, offered: string[], picked: string[]): boolean {
  if (picked.length) return true;
  if (key === "kind") return offered.some((kind) => kind !== "sports");
  if (key === "language") return offered.some(Boolean);
  return key !== "came_in_with" || offered.length > 0;
}

export const FLAG_FILTERS: { key: FlagFilter; label: string }[] = [
  { key: "is_rookie", label: "Rookie" },
  { key: "is_autographed", label: "Auto" },
  { key: "is_relic", label: "Relic" },
  { key: "numbered", label: "Numbered" },
  { key: "is_color_match", label: "Color match" },
  { key: "is_number_match", label: "Number match" },
];

export const NOT_FILLED_IN = "Not filled in";

export function countFilters(filters: CardFilters): number {
  return Object.values(filters).filter((value) => (Array.isArray(value) ? value.length > 0 : value !== null)).length;
}

/** Any → yes → no → any. */
export function nextFlag(flag: boolean | null): boolean | null {
  if (flag === null) return true;
  return flag ? false : null;
}

export interface FilterChip {
  label: string;
  /** The filters without this one. */
  without: CardFilters;
}

const dollars = (cents: number) => `$${(cents / 100).toFixed(2)}`;

/** Each filter that is on, in words, to show next to the search. */
export function filterChips(filters: CardFilters): FilterChip[] {
  const lists = LIST_FILTERS.flatMap(({ key, label }) =>
    filters[key].map((value) => ({
      label: choiceWords(key, value) || `${label}: ${NOT_FILLED_IN.toLowerCase()}`,
      without: { ...filters, [key]: filters[key].filter((each) => each !== value) },
    })),
  );
  const flags = FLAG_FILTERS.flatMap(({ key, label }) =>
    filters[key] === null
      ? []
      : [{ label: filters[key] ? label : `Not ${label.toLowerCase()}`, without: { ...filters, [key]: null } }],
  );
  const limit = (key: keyof CardFilters, words: string, show: (value: never) => string = String) =>
    filters[key] === null
      ? []
      : [{ label: `${words} ${show(filters[key] as never)}`, without: { ...filters, [key]: null } }];
  return [
    ...lists,
    ...flags,
    ...limit("cost_min_cents", "Cost from", dollars),
    ...limit("cost_max_cents", "Cost to", dollars),
    ...limit("listed_price_min_cents", "Listed from", dollars),
    ...limit("listed_price_max_cents", "Listed to", dollars),
    ...limit("purchased_from", "Bought from"),
    ...limit("purchased_to", "Bought to"),
    ...limit("listed_from", "Listed since"),
    ...limit("listed_to", "Listed until"),
    ...limit("extra_field", "Extra field:"),
    ...limit("extra_contains", "Extra field has"),
  ];
}

/** "12.50" → 1250. Anything that isn't an amount (yet) is no limit. */
export function centsLimit(typed: string): number | null {
  const amount = typed.replace(/[$,\s]/g, "");
  return /^(\d+\.?\d*|\.\d+)$/.test(amount) ? Math.round(Number(amount) * 100) : null;
}
