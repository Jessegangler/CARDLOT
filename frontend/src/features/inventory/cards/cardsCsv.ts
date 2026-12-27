/** The card table as a CSV file, for Excel or Google Sheets. Pure functions. */

import { can } from "../../../lib/whoIsIn";
import type { CardRow } from "./cardsApi";
import { STATUS_LABELS } from "./cardTableLogic";

const dollars = (cents: number | null) => (cents === null ? "" : (cents / 100).toFixed(2));

type CsvColumn = { title: string; cell: (card: CardRow) => string };

const TOTAL_COST: CsvColumn = { title: "Total cost", cell: (card) => dollars(card.cost_cents ?? null) };
const COLUMNS: CsvColumn[] = [
  { title: "Serial #", cell: (card) => card.serial },
  { title: "Status", cell: (card) => STATUS_LABELS[card.status] },
  { title: "Card title", cell: (card) => card.description },
  { title: "Cards", cell: (card) => String(card.group_count) },
  { title: "Sport", cell: (card) => card.sport },
  { title: "Lot", cell: (card) => card.lot },
  { title: "Assigned to", cell: (card) => card.assigned_to },
  { title: "Location", cell: (card) => card.location },
  { title: "Purchase date", cell: (card) => card.purchase_date ?? "" },
  TOTAL_COST,
  { title: "Listed date", cell: (card) => card.listed_date ?? "" },
  { title: "Listed price", cell: (card) => dollars(card.listed_price_cents) },
];

const NEGATIVE_AMOUNT = /^-\d+(\.\d+)?$/;

/**
 * Quotes what needs it. Text that a spreadsheet would run as a formula gets a leading apostrophe, but a negative amount
 * must not: it would turn into text, and a sum would skip it.
 */
function quoted(text: string): string {
  const safe = /^[=+\-@]/.test(text) && !NEGATIVE_AMOUNT.test(text) ? `'${text}` : text;
  return /[",\n\r]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

/** One line per item under the column titles. */
export function toCsv<Item>(columns: { title: string; cell: (item: Item) => string }[], items: Item[]): string {
  const rows = [columns.map(({ title }) => title), ...items.map((item) => columns.map(({ cell }) => cell(item)))];
  // The mark at the start tells Excel the file is UTF-8, so accents survive.
  return "\uFEFF" + rows.map((row) => row.map(quoted).join(",")).join("\r\n");
}

/** The usual columns, without the cost for someone who isn't sent it, and then one for each extra field that one of these
 * cards has. */
export function cardsCsv(cards: CardRow[]): string {
  const headings = [...new Set(cards.flatMap((card) => Object.keys(card.extra_fields ?? {})))];
  const taken = new Set(COLUMNS.map(({ title }) => title.toLowerCase()));
  const extras = headings.map((heading) => ({
    title: taken.has(heading.toLowerCase()) ? `${heading} (extra field)` : heading,
    cell: (card: CardRow) => card.extra_fields?.[heading] ?? "",
  }));
  const usual = can("see_cost") ? COLUMNS : COLUMNS.filter((column) => column !== TOTAL_COST);
  return toCsv([...usual, ...extras], cards);
}
