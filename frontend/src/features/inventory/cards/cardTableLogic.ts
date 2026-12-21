/** Card database rules: the status filters (saved views) and sorting. Pure functions. */

import type { CardRow, CardStatus } from "./cardsApi";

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

export type SortKey =
  | "serial"
  | "description"
  | "status"
  | "cost_cents"
  | "sport"
  | "assigned_to"
  | "purchase_date"
  | "listed_price_cents"
  | "days_in_stock"
  | "location";
export interface Sort {
  key: SortKey;
  ascending: boolean;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** Days since the card was bought, for cards still on hand. Sold or lost cards, or no purchase date: null. */
export function daysInStock(card: CardRow, today: Date = new Date()): number | null {
  if (!card.purchase_date || card.status === "sold" || card.status === "lost") return null;
  const [year, month, day] = card.purchase_date.split("-").map(Number);
  const bought = Date.UTC(year, month - 1, day);
  const now = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
  return Math.max(0, Math.round((now - bought) / DAY_MS));
}

function sortValue(card: CardRow, key: SortKey, today: Date): string | number | null {
  if (key === "days_in_stock") return daysInStock(card, today);
  const value = card[key];
  return value === "" ? null : value;
}

/** Sorts by any column; blanks always go last; ties by serial. */
export function sortCards(cards: CardRow[], sort: Sort, today: Date = new Date()): CardRow[] {
  const direction = sort.ascending ? 1 : -1;
  return [...cards].sort((a, b) => {
    const left = sortValue(a, sort.key, today);
    const right = sortValue(b, sort.key, today);
    if (left === null || right === null) {
      if (left !== right) return left === null ? 1 : -1;
      return a.serial.localeCompare(b.serial);
    }
    const order =
      typeof left === "number" && typeof right === "number" ? left - right : String(left).localeCompare(String(right));
    return order * direction || a.serial.localeCompare(b.serial);
  });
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
