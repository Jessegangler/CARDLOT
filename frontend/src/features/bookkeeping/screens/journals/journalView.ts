/**
 * Which manual journals the list shows (tab, search, dates, sort, page) and the arithmetic of the journal form.
 * Kept apart from the screens so the rules can be tested without rendering them.
 */

import type { EntryLine, Journal, JournalInput, JournalStatus } from "../../api";
import { accountLabel, money, parseMoney } from "../../format";

export type JournalTab = "all" | JournalStatus;

export const JOURNAL_TABS: { tab: JournalTab; label: string }[] = [
  { tab: "all", label: "All items" },
  { tab: "draft", label: "Draft" },
  { tab: "posted", label: "Posted" },
  { tab: "voided", label: "Voided" },
];

export type JournalColumn = "narration" | "status" | "entry_date" | "total_cents" | "files";
export interface JournalSort {
  column: JournalColumn;
  ascending: boolean;
}
export const DEFAULT_JOURNAL_SORT: JournalSort = { column: "entry_date", ascending: false };

export interface JournalFilter {
  tab: JournalTab;
  search: string;
  dateFrom: string;
  dateTo: string;
}

export const PAGE_SIZES = [25, 50, 100, 200];
export const DEFAULT_PAGE_SIZE = 100;

/** The journals on one tab, within the dates, that match the search. An empty date leaves that end open. */
export function visibleJournals(journals: Journal[], filter: JournalFilter, sort: JournalSort): Journal[] {
  const needle = filter.search.trim().toLowerCase();
  return journals
    .filter((journal) => filter.tab === "all" || journal.status === filter.tab)
    .filter((journal) => !filter.dateFrom || journal.entry_date >= filter.dateFrom)
    .filter((journal) => !filter.dateTo || journal.entry_date <= filter.dateTo)
    .filter((journal) => !needle || searchText(journal).includes(needle))
    .sort((a, b) => compare(a, b, sort));
}

export function journalCounts(journals: Journal[]): Record<JournalTab, number> {
  const counts = { all: journals.length, draft: 0, posted: 0, voided: 0 };
  for (const journal of journals) counts[journal.status] += 1;
  return counts;
}

/** A new column starts with its natural order: newest and largest first, words from A. */
export function nextJournalSort(current: JournalSort, column: JournalColumn): JournalSort {
  if (current.column === column) return { column, ascending: !current.ascending };
  return { column, ascending: column === "narration" || column === "status" };
}

/** Only a journal typed by hand in the app can change; the others belong to a payout, a sale or Xero's history. */
export function canEdit(journal: Journal): boolean {
  return journal.source === "manual" && journal.status !== "voided";
}

/** "#124", or Xero's own number for a journal that came over from there. */
export function journalNumber(journal: Journal): string {
  return journal.xero_journal_id === null ? `#${journal.id}` : `Xero #${journal.xero_journal_id}`;
}

/** Everything a person might remember about a journal: its title, number, accounts, descriptions and amounts. */
function searchText(journal: Journal): string {
  const lines = journal.lines.map(
    (line) =>
      `${accountLabel({ code: line.account_code, name: line.account_name })} ${line.description} ` +
      money(line.debit_cents || line.credit_cents),
  );
  const total = money(journal.total_cents);
  return [journal.narration, journalNumber(journal), total, total.replace(/,/g, ""), ...lines].join(" ").toLowerCase();
}

function compare(a: Journal, b: Journal, sort: JournalSort): number {
  const direction = sort.ascending ? 1 : -1;
  const [left, right] = [a[sort.column], b[sort.column]];
  const order =
    typeof left === "number" && typeof right === "number" ? left - right : String(left).localeCompare(String(right));
  return (order || a.id - b.id) * direction;
}

/** One row of the journal form, as typed. */
export interface FormLine {
  key: number;
  accountId: number | "";
  debit: string;
  credit: string;
  description: string;
  cardId: number | null;
  contactId: number | null;
}

let lastKey = 0;

/** `key` keeps each row's inputs in place while rows are added, copied and removed. */
export function blankLine(): FormLine {
  return newLine({ accountId: "", debit: "", credit: "", description: "", cardId: null, contactId: null });
}

export function copyLine(line: FormLine): FormLine {
  return newLine(line);
}

export function toFormLine(line: EntryLine): FormLine {
  return newLine({
    accountId: line.account_id,
    debit: typedAmount(line.debit_cents),
    credit: typedAmount(line.credit_cents),
    description: line.description,
    cardId: line.card_id,
    contactId: line.contact_id,
  });
}

function newLine(fields: Omit<FormLine, "key">): FormLine {
  lastKey += 1;
  return { ...fields, key: lastKey };
}

function typedAmount(cents: number): string {
  return cents ? (cents / 100).toFixed(2) : "";
}

export interface FormTotals {
  debit: number;
  credit: number;
}

export function formTotals(lines: FormLine[]): FormTotals {
  return {
    debit: lines.reduce((sum, line) => sum + (parseMoney(line.debit) ?? 0), 0),
    credit: lines.reduce((sum, line) => sum + (parseMoney(line.credit) ?? 0), 0),
  };
}

/** A row nobody typed an account or an amount in. It is left out when the journal is saved. */
function isUnused(line: FormLine): boolean {
  return line.accountId === "" && !line.debit.trim() && !line.credit.trim();
}

/** What stops the journal from being saved, in the order a person would fix it; "" when nothing does. */
export function formProblem(title: string, entryDate: string, lines: FormLine[]): string {
  if (!title.trim()) return "Give the journal a title.";
  if (!entryDate) return "Pick a date.";
  const used = lines.filter((line) => !isUnused(line));
  for (const line of used) {
    const row = lines.indexOf(line) + 1;
    if (line.accountId === "") return `Pick an account on line ${row}.`;
    const typed = [line.debit, line.credit].filter((text) => text.trim());
    if (typed.length !== 1) return `Line ${row} needs a debit or a credit, not ${typed.length ? "both" : "neither"}.`;
    if ((parseMoney(typed[0]) ?? 0) <= 0) return `The amount on line ${row} is not a number above zero.`;
  }
  if (used.length < 2) return "A journal needs at least two lines.";
  const { debit, credit } = formTotals(used);
  if (debit !== credit) return `Debits and credits are ${money(Math.abs(debit - credit))} apart.`;
  return "";
}

/** The form as the server takes it. Call it only when `formProblem` finds nothing. */
export function toJournalInput(
  title: string,
  entryDate: string,
  lines: FormLine[],
  useTitleAsDescription: boolean,
  postNow: boolean,
): JournalInput {
  const reference = title.trim();
  return {
    entry_date: entryDate,
    reference,
    post_now: postNow,
    lines: lines
      .filter((line) => !isUnused(line))
      .map((line) => ({
        account_id: Number(line.accountId),
        debit_cents: parseMoney(line.debit) ?? 0,
        credit_cents: parseMoney(line.credit) ?? 0,
        description: line.description.trim() || (useTitleAsDescription ? reference : ""),
        card_id: line.cardId,
        contact_id: line.contactId,
      })),
  };
}
