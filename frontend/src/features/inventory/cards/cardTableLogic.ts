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

export type SortKey = "serial" | "description" | "status" | "cost_cents";
export interface Sort {
  key: SortKey;
  ascending: boolean;
}

export function sortCards(cards: CardRow[], sort: Sort): CardRow[] {
  const direction = sort.ascending ? 1 : -1;
  return [...cards].sort((a, b) => {
    const left = a[sort.key];
    const right = b[sort.key];
    const order =
      typeof left === "number" && typeof right === "number" ? left - right : String(left).localeCompare(String(right));
    return order * direction || a.serial.localeCompare(b.serial);
  });
}

/** Clicking the column already sorted flips it; another column sorts ascending (cost: highest first). */
export function nextSort(current: Sort, key: SortKey): Sort {
  if (current.key === key) return { key, ascending: !current.ascending };
  return { key, ascending: key !== "cost_cents" };
}

/** Cost per card for a group row ("40 cards, $0.25 each"), or the cost for a single card. */
export function costLabel(card: CardRow, format: (cents: number) => string): string {
  if (card.group_count <= 1) return format(card.cost_cents);
  return `${format(card.cost_cents)} (${card.group_count} cards)`;
}
