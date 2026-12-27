/** The columns the card table can show, and each person's own pick and order of them (#221). Pure functions. */

import { can } from "../../../lib/whoIsIn";
import { formatCents } from "../purchase/purchaseLogic";
import { sportIcon } from "./cardEditLogic";
import type { FlagFact, TextFact } from "./cardFacts";
import type { CardRow, SortKey } from "./cardsApi";
import { KIND_WORDS } from "./kinds";
import { statusLabel, costLabel, daysInStock } from "./cardTableLogic";

export type ColumnKey = SortKey | "print_run" | "notes" | "came_in_with";

export interface Column {
  key: ColumnKey;
  label: string;
  cell: (card: CardRow) => string;
  /** How wide it may get: see inventoryDatabase.css. */
  className?: string;
  /** What it sorts by. Left out: this column can't be sorted. */
  sort?: SortKey;
}

const NOTHING = "—";
const WORDS = "card-table-words";
const NUMBER = "card-table-number";

const words = (key: TextFact & SortKey, label: string): Column => ({
  key,
  label,
  cell: (card) => card[key] || NOTHING,
  className: WORDS,
  sort: key,
});
const tick = (key: FlagFact, label: string): Column => ({
  key,
  label,
  cell: (card) => (card[key] ? "✓" : NOTHING),
  sort: key,
});

/** Every column there is. Which ones this person can pick: `columnsToPick`. */
export const COLUMNS: Column[] = [
  { key: "status", label: "Status", cell: (card) => statusLabel(card), sort: "status" },
  {
    key: "description",
    label: "Card title",
    cell: (card) => card.description,
    className: "card-table-title",
    sort: "description",
  },
  { key: "sport", label: "Sport", cell: (card) => (card.sport ? sportIcon(card.sport) : NOTHING), sort: "sport" },
  { key: "lot", label: "Lot", cell: (card) => card.lot || NOTHING, className: WORDS, sort: "lot" },
  {
    key: "cost_cents",
    label: "Total cost",
    cell: (card) => costLabel(card, formatCents),
    className: NUMBER,
    sort: "cost_cents",
  },
  {
    key: "listed_price_cents",
    label: "Listed price",
    cell: (card) => (card.listed_price_cents === null ? NOTHING : formatCents(card.listed_price_cents)),
    className: NUMBER,
    sort: "listed_price_cents",
  },
  { key: "days_in_stock", label: "Days in stock", cell: daysLabel, className: NUMBER, sort: "days_in_stock" },
  { key: "serial", label: "Serial #", cell: (card) => card.serial, className: "card-table-serial", sort: "serial" },
  {
    key: "kind",
    label: "What it is",
    cell: (card) => KIND_WORDS[card.kind ?? "sports"],
    className: WORDS,
    sort: "kind",
  },
  words("player", "Player"),
  words("team", "Team"),
  words("year", "Year"),
  words("manufacturer", "Brand"),
  words("set_name", "Set"),
  words("insert_name", "Insert"),
  words("variation", "Parallel"),
  words("card_number", "Card number"),
  words("language", "Language"),
  { key: "print_run", label: "Numbered", cell: (card) => card.print_run || NOTHING },
  words("grader", "Graded by"),
  { ...words("grade", "Grade"), className: NUMBER },
  tick("is_rookie", "Rookie"),
  tick("is_autographed", "Auto"),
  tick("is_relic", "Relic"),
  tick("is_color_match", "Color match"),
  tick("is_number_match", "Number match"),
  {
    key: "assigned_to",
    label: "Assigned to",
    cell: (card) => card.assigned_to || NOTHING,
    className: WORDS,
    sort: "assigned_to",
  },
  { key: "location", label: "Location", cell: (card) => card.location || NOTHING, className: WORDS, sort: "location" },
  { key: "came_in_with", label: "Came in with", cell: (card) => card.came_in_with || NOTHING, className: WORDS },
  {
    key: "purchase_date",
    label: "Purchase date",
    cell: (card) => card.purchase_date ?? NOTHING,
    sort: "purchase_date",
  },
  { key: "listed_date", label: "Listed date", cell: (card) => card.listed_date ?? NOTHING, sort: "listed_date" },
  {
    key: "times_shown",
    label: "Times shown",
    cell: (card) => String(card.times_shown),
    className: NUMBER,
    sort: "times_shown",
  },
  { key: "notes", label: "Notes", cell: (card) => card.notes || NOTHING, className: WORDS },
];

export const STANDARD_COLUMNS: ColumnKey[] = [
  "status",
  "description",
  "sport",
  "lot",
  "cost_cents",
  "listed_price_cents",
  "days_in_stock",
];
/** Without the cost for someone who may not see it (#582). */
export const columnsToPick = (): Column[] => COLUMNS.filter(({ key }) => key !== "cost_cents" || can("see_cost"));

export const standardColumns = (): ColumnKey[] =>
  STANDARD_COLUMNS.filter((key) => columnsToPick().some((column) => column.key === key));

/** Always shown, so a row can be recognized. */
export const FIXED_COLUMN: ColumnKey = "description";

function daysLabel(card: CardRow): string {
  const days = daysInStock(card);
  return days === null ? NOTHING : `${days} d`;
}

export function columnsFor(keys: ColumnKey[]): Column[] {
  return keys.flatMap((key) => columnsToPick().find((column) => column.key === key) ?? []);
}

/** A saved layout without what this version doesn't know, or the standard one when nothing was saved. */
export function cleanColumns(saved: unknown): ColumnKey[] {
  if (!Array.isArray(saved)) return standardColumns();
  const known = [...new Set(saved)].filter((key) =>
    columnsToPick().some((column) => column.key === key),
  ) as ColumnKey[];
  if (known.length === 0) return standardColumns();
  return known.includes(FIXED_COLUMN) ? known : [FIXED_COLUMN, ...known];
}

export function toggleColumn(keys: ColumnKey[], key: ColumnKey): ColumnKey[] {
  if (key === FIXED_COLUMN) return keys;
  return keys.includes(key) ? keys.filter((each) => each !== key) : [...keys, key];
}

/** Puts `key` where `target` is; the ones between move over. */
export function moveColumn(keys: ColumnKey[], key: ColumnKey, target: ColumnKey): ColumnKey[] {
  const to = keys.indexOf(target);
  if (to < 0 || !keys.includes(key)) return keys;
  const rest = keys.filter((each) => each !== key);
  return [...rest.slice(0, to), key, ...rest.slice(to)];
}
