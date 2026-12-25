/** What a person changes about how their spreadsheet is read, and the words around it. Pure functions. */

import { toCsv } from "../cards/cardsCsv";
import { formatCents } from "../purchase/purchaseLogic";
import type { AskedRow, Becomes, Doubt, DoubtKind, DraftCard, Preview, ProblemRow, Sheet } from "./spreadsheetApi";

export interface RowPlace {
  sheet: string;
  row: number;
}

export interface TypedCell extends RowPlace {
  column: number;
  value: string;
}

export interface Choices {
  /** The sheets to read. Null: every sheet that looks like an inventory. */
  sheets: string[] | null;
  corrections: { sheet: string; column: number; field: string | null }[];
  /** Is 3/4/2026 April 3? Null: not asked, or not answered. */
  dayFirst: boolean | null;
  /** What a person typed in place of a cell. */
  typed: TypedCell[];
  leaveOut: RowPlace[];
  /** Rows that may be in already, and come in all the same: a whole kind of doubt, or an answer for one row. */
  bringIn: { doubts: DoubtKind[]; rows: { sheet: string; row: number; bring_in: boolean }[] };
  /** What rows with many cards become. Without an answer the server decides. */
  boxes: { sheet: string; row: number; becomes: Becomes }[];
}

export const NO_CHOICES: Choices = {
  sheets: null,
  corrections: [],
  dayFirst: null,
  typed: [],
  leaveOut: [],
  bringIn: { doubts: [], rows: [] },
  boxes: [],
};

export const LEAVE_OUT = "leave_out";

/** One column gets another field. A field has one column, so an earlier choice of the same field in that sheet goes. */
export function changeColumn(choices: Choices, sheet: string, column: number, field: string | null): Choices {
  const isReplaced = (earlier: Choices["corrections"][number]) =>
    earlier.sheet === sheet &&
    (earlier.column === column || (field !== null && field !== LEAVE_OUT && earlier.field === field));
  const kept = choices.corrections.filter((earlier) => !isReplaced(earlier));
  return { ...choices, corrections: [...kept, { sheet, column, field }] };
}

export function toggleSheet(choices: Choices, sheets: Sheet[], name: string): Choices {
  const read = choices.sheets ?? sheets.filter((sheet) => sheet.is_read).map((sheet) => sheet.name);
  return { ...choices, sheets: read.includes(name) ? read.filter((each) => each !== name) : [...read, name] };
}

export const isRow = (one: RowPlace) => (other: RowPlace) => one.sheet === other.sheet && one.row === other.row;

/** Values for some cells of one row, by column. What was typed in its other cells stays. */
export function typeInRow(choices: Choices, { sheet, row }: RowPlace, cells: Record<number, string>): Choices {
  const kept = choices.typed.filter((cell) => !(isRow({ sheet, row })(cell) && cell.column in cells));
  const typed = Object.entries(cells).map(([column, value]) => ({ sheet, row, column: Number(column), value }));
  return { ...choices, typed: [...kept, ...typed] };
}

export function leaveOutRow(choices: Choices, { sheet, row }: RowPlace): Choices {
  const others = putRowBack(choices, { sheet, row });
  return { ...others, leaveOut: [...others.leaveOut, { sheet, row }] };
}

/** The row as it is in the file. */
export function putRowBack(choices: Choices, place: RowPlace): Choices {
  const isOther = (row: RowPlace) => !isRow(place)(row);
  return { ...choices, typed: choices.typed.filter(isOther), leaveOut: choices.leaveOut.filter(isOther) };
}

/** The rows a person changed or left out, each once, in the order of the file. Not the ones that still need a look. */
export function settledRows({ typed, leaveOut }: Choices, problems: ProblemRow[]): RowPlace[] {
  const rows = [...typed, ...leaveOut].filter((place) => !problems.some(isRow(place)));
  const once = rows.filter((place, index) => rows.findIndex(isRow(place)) === index);
  return once.sort((one, other) => one.sheet.localeCompare(other.sheet) || one.row - other.row);
}

/** One answer for every row of a kind. It replaces the answers for its rows. */
export function answerDoubt(choices: Choices, doubt: Doubt, bringIn: boolean): Choices {
  const others = choices.bringIn.doubts.filter((kind) => kind !== doubt.kind);
  const rows = choices.bringIn.rows.filter((row) => !doubt.first_rows.some(isRow(row)));
  return { ...choices, bringIn: { doubts: bringIn ? [...others, doubt.kind] : others, rows } };
}

export function answerRow(choices: Choices, { sheet, row }: AskedRow, bringIn: boolean): Choices {
  const answer = { sheet, row, bring_in: bringIn };
  const others = choices.bringIn.rows.filter((each) => !isRow(answer)(each));
  return { ...choices, bringIn: { ...choices.bringIn, rows: [...others, answer] } };
}

export function answerBox(choices: Choices, { sheet, row }: RowPlace, becomes: Becomes): Choices {
  const others = choices.boxes.filter((each) => !isRow({ sheet, row })(each));
  return { ...choices, boxes: [...others, { sheet, row, becomes }] };
}

export const count = (number: number, one: string, many = `${one}s`) =>
  `${number.toLocaleString("en-US")} ${number === 1 ? one : many}`;

/** "Mar 20, 2026" */
export function dayText(iso: string): string {
  const day = new Date(`${iso.slice(0, 10)}T00:00`);
  return day.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

/** The facts of a card under its title: what it is, where it came from, and their own columns. */
export function cardFacts(card: DraftCard): string[] {
  const { details } = card;
  const text = (key: string) => String(details[key] || "");
  return [
    [text("year"), text("set_name")].filter(Boolean).join(" "),
    text("player"),
    [text("sport"), text("team")].filter(Boolean).join(", "),
    [text("grader"), text("grade")].filter(Boolean).join(" "),
    text("graded_answer") === "No" ? "Not graded" : "",
    text("print_run") && `Numbered ${text("print_run")}`,
    text("numbered_answer") === "No" ? "Not numbered" : "",
    text("lot") && `Lot: ${text("lot")}`,
    details.purchase_date ? `Bought ${dayText(details.purchase_date)}` : "",
    card.bought_from && `From ${card.bought_from}`,
    text("location") && `Kept in: ${text("location")}`,
    ...Object.entries(card.extras).map(([heading, words]) => `${heading}: ${words}`),
  ].filter(Boolean);
}

/** What was paid, asked and received, each only when the file says it. */
export function cardMoney(card: DraftCard): string[] {
  const { details } = card;
  const sold = details.sheet_sold_price_cents;
  return [
    details.purchase_fees_cents ? `+ ${formatCents(details.purchase_fees_cents)} shipping and fees` : "",
    details.status === "listed" && details.listed_price_cents
      ? `Asking ${formatCents(details.listed_price_cents)}`
      : "",
    details.status === "sold" && sold != null ? `Sold for ${formatCents(sold)}` : "",
    details.status === "sold" && details.sheet_sold_date ? dayText(details.sheet_sold_date) : "",
  ].filter(Boolean);
}

/** The rows that need a look, under their own headings, with what is wrong at the end. */
export function problemsCsv(problems: ProblemRow[]): string {
  const headings = [...new Set(problems.flatMap((problem) => Object.keys(problem.values)))];
  return toCsv<ProblemRow>(
    [
      ...headings.map((title) => ({ title, cell: (problem: ProblemRow) => problem.values[title] ?? "" })),
      { title: "Sheet and row", cell: (problem) => `${problem.sheet}, row ${problem.row}` },
      { title: "What needs a look", cell: (problem) => problem.reason },
    ],
    problems,
  );
}

export function readyWords({ cards, problem_rows }: Preview["totals"]): string {
  const ready = cards ? `${count(cards, "card is", "cards are")} ready` : "No cards to bring in";
  return problem_rows ? `${ready}, ${count(problem_rows, "row needs", "rows need")} a look` : ready;
}
