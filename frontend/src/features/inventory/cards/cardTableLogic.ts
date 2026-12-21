/** Card database rules: the status views, the filters, and which way a column sorts first. Pure functions. */

import type { CardFilters, CardRow, CardStatus, FilterChoices, Sort, SortKey } from "./cardsApi";

export const STATUS_LABELS: Record<CardStatus, string> = {
  hold: "Hold",
  listed: "Listed",
  at_grader: "At grader",
  sold: "Sold",
  lost: "Lost / gone",
};

/** The filter chips above the table. "In stock" is Hold plus Listed. */
export const VIEWS: { key: string; label: string; statuses: CardStatus[] }[] = [
  { key: "in_stock", label: "In stock", statuses: ["hold", "listed"] },
  { key: "hold", label: "Hold", statuses: ["hold"] },
  { key: "listed", label: "Listed", statuses: ["listed"] },
  { key: "at_grader", label: "At grader", statuses: ["at_grader"] },
  { key: "sold", label: "Sold", statuses: ["sold"] },
  { key: "lost", label: "Lost / gone", statuses: ["lost"] },
  { key: "all", label: "All", statuses: [] },
];

const DAY_MS = 24 * 60 * 60 * 1000;

/** Days since the card was bought, for cards still on hand. Sold or lost cards, or no purchase date: null. */
export function daysInStock(card: CardRow, today: Date = new Date()): number | null {
  if (!card.purchase_date || card.status === "sold" || card.status === "lost") return null;
  const [year, month, day] = card.purchase_date.split("-").map(Number);
  const bought = Date.UTC(year, month - 1, day);
  const now = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
  return Math.max(0, Math.round((now - bought) / DAY_MS));
}

const HIGHEST_FIRST: SortKey[] = ["cost_cents", "listed_price_cents", "days_in_stock", "purchase_date"];

/** Clicking the column already sorted flips it; money, days and dates start highest (newest) first. */
export function nextSort(current: Sort, key: SortKey): Sort {
  if (current.key === key) return { key, ascending: !current.ascending };
  return { key, ascending: !HIGHEST_FIRST.includes(key) };
}

/** Cost per card for a group row ("40 cards, $0.25 each"), or the cost for a single card. */
export function costLabel(card: CardRow, format: (cents: number) => string): string {
  if (card.group_count <= 1) return format(card.cost_cents);
  return `${format(card.cost_cents)} (${card.group_count} cards)`;
}

export const NO_FILTERS: CardFilters = {
  sport: null,
  lot: null,
  assigned_to: null,
  location: null,
  cost_min_cents: null,
  cost_max_cents: null,
  listed_price_min_cents: null,
  listed_price_max_cents: null,
  purchased_from: null,
  purchased_to: null,
};

type ChoiceKey = "sport" | "lot" | "assigned_to" | "location";

/** The drop-downs of the filter panel, and which list of choices each one offers. */
export const CHOICE_FILTERS: { key: ChoiceKey; label: string; choices: keyof FilterChoices }[] = [
  { key: "sport", label: "Sport", choices: "sports" },
  { key: "lot", label: "Lot", choices: "lots" },
  { key: "assigned_to", label: "Assigned to", choices: "assigned_to" },
  { key: "location", label: "Location", choices: "locations" },
];

export function countFilters(filters: CardFilters): number {
  return Object.values(filters).filter((value) => value !== null).length;
}

/** "12.50" → 1250. Anything that isn't an amount (yet) is no limit. */
export function centsLimit(typed: string): number | null {
  const amount = typed.replace(/[$,\s]/g, "");
  return /^(\d+\.?\d*|\.\d+)$/.test(amount) ? Math.round(Number(amount) * 100) : null;
}
