/** Bringing in a spreadsheet of cards (#433): backend/cardlot/routes/import_previews.py. */

import { getJson, patchJson, postForm, postJson } from "../../../lib/apiClient";
import type { CardStatus } from "../cards/cardsApi";
import type { Choices } from "./spreadsheetLogic";

const INVENTORY = "/api/inventory";

export interface SheetColumn {
  index: number;
  heading: string;
  /** A field's key, "leave_out", or null: kept on each card as an extra field. */
  field: string | null;
  sureness: "sure" | "guess" | "none";
  why: string;
  samples: string[];
  chosen_by_person: boolean;
  /** A person said yes to it when a sheet with the same headings came in before. */
  as_last_time: boolean;
}

export interface Sheet {
  name: string;
  is_read: boolean;
  /** Why it is not read, or "". */
  reason: string;
  recognised_as: string | null;
  cards: number;
  columns: SheetColumn[];
  /** Nothing in the sheet settles whether 3/4/2026 is March 4 or April 3. */
  asks_day_first: boolean;
  warnings: string[];
}

export interface DraftCard {
  sheet: string;
  row: number;
  /** By the names of the server's Card columns. What the title says is only filled in where the file is silent. */
  details: {
    description: string;
    status: CardStatus;
    cost_cents: number;
    group_count: number;
    purchase_fees_cents?: number | null;
    purchase_date?: string | null;
    listed_price_cents?: number | null;
    sheet_sold_price_cents?: number | null;
    sheet_sold_date?: string | null;
    [field: string]: string | number | boolean | null | undefined;
  };
  own_number: string;
  bought_from: string;
  extras: Record<string, string>;
}

export interface ProblemRow {
  sheet: string;
  row: number;
  reason: string;
  /** The whole row, by heading. */
  values: Record<string, string>;
  /** The columns to put right, by index. */
  columns: number[];
}

export interface SomeCards {
  cards: number;
  cost_cents: number;
}

/** Why a row may be a card that is in already, or not. */
export type DoubtKind = "other_card" | "shared_number" | "other_number" | "looks_the_same";

export interface AskedRow {
  sheet: string;
  row: number;
  title: string;
  cost_cents: number;
  /** The card that is in, and that it looks like. */
  serial: string;
  card_title: string;
  card_cost_cents: number;
  bring_in: boolean;
}

export interface Doubt extends SomeCards {
  kind: DoubtKind;
  rows: number;
  bring_in: boolean;
  first_rows: AskedRow[];
}

export type Becomes = "cards" | "pile" | "out";

/** A row with many cards: a group of the same card, or a box of cheap cards kept by count (#481). */
export interface Box {
  sheet: string;
  row: number;
  name: string;
  cards: number;
  cost_cents: number;
  asking_price_cents: number | null;
  becomes: Becomes;
  /** How many our pile with the same name has. Null: there is none. */
  cards_in_pile: number | null;
}

export interface Preview {
  file_name: string;
  /** Why this same file can't be saved again, or "". */
  already_in: string;
  fields: { key: string; label: string }[];
  sheets: Sheet[];
  /** Of the cards that come in. */
  totals: {
    cards: number;
    cost_cents: number;
    purchase_fees_cents: number;
    sold: number;
    listed: number;
    problem_rows: number;
  };
  /** The cards of the file that are in already. `left_out` are the sure ones, and the asked ones that stay out. */
  again: { in_file: SomeCards; sure: SomeCards; left_out: SomeCards; doubts: Doubt[] };
  /** Left out when no row has many cards. */
  boxes?: Box[];
  more_boxes?: number;
  /** To send back with the save: it is refused when something about these cards changed since. */
  seen: string;
  cards: DraftCard[];
  problems: ProblemRow[];
  more_problems: number;
  /** Cards that come in without what a cell says, because it can't be read. */
  left_blank: ProblemRow[];
  more_left_blank: number;
  warnings: string[];
}

export interface SheetImport {
  id: number;
  created_at: string;
  created_by: string;
  file_name: string;
  /** What its cards are found by in the inventory, under Filters. */
  name: string;
  cards: number;
  cost_cents: number;
  /** Of `cards`, the ones that went in low-value piles. */
  pile_cards?: number;
  sold_cards: number;
  rows_left_out: number;
  rows_already_in: number;
  undone_at: string | null;
  can_undo: boolean;
  why_not: string;
}

function formOf(file: File, choices: Choices): FormData {
  const form = new FormData();
  form.append("file", file);
  if (choices.sheets) form.append("sheets", JSON.stringify(choices.sheets));
  if (choices.corrections.length) form.append("corrections", JSON.stringify(choices.corrections));
  if (choices.dayFirst !== null) form.append("day_first", String(choices.dayFirst));
  if (choices.typed.length) form.append("typed", JSON.stringify(choices.typed));
  if (choices.leaveOut.length) form.append("leave_out", JSON.stringify(choices.leaveOut));
  const { doubts, rows } = choices.bringIn;
  if (doubts.length) form.append("bring_in_doubts", JSON.stringify(doubts));
  if (rows.length) form.append("bring_in_rows", JSON.stringify(rows));
  if (choices.boxes.length) form.append("boxes", JSON.stringify(choices.boxes));
  return form;
}

export const readSpreadsheet = (file: File, choices: Choices) =>
  postForm<Preview>(`${INVENTORY}/import-previews`, formOf(file, choices));

/** Saves it, if the file still gives what is on the screen. */
export function saveSpreadsheet(file: File, choices: Choices, preview: Preview): Promise<SheetImport> {
  const form = formOf(file, choices);
  form.append("cards", String(preview.totals.cards));
  form.append("cost_cents", String(preview.totals.cost_cents));
  form.append("seen", preview.seen);
  return postForm<SheetImport>(`${INVENTORY}/imports`, form);
}

export const loadImports = () => getJson<SheetImport[]>(`${INVENTORY}/imports`);

export const renameImport = (id: number, name: string) =>
  patchJson<{ name: string }>(`${INVENTORY}/imports/${id}`, { name });

export const undoImport = (id: number) => postJson<SheetImport>(`${INVENTORY}/imports/${id}/undo`, {});
