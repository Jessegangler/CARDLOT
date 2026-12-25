/** What we kept (#330): the Profit and Loss, month by month, in the five lines the owners read. Nothing is added up a
 * second way: every account row of the report lands in exactly one line. Whole cents. Pure functions. */

import type { Statement } from "../bookkeeping/api";
import type { MonthBeside } from "./performanceApi";
import { money } from "./salesLogic";

/** What it takes to sell a card (backend services/accounts.py): shipping, merchant, eBay and Whatnot fees. */
const SELLING_ACCOUNTS = new Set(["5300", "6040", "6041", "6042"]);

/** Below this many months one large bill still moves the average a lot. */
const ROUGH_BELOW_MONTHS = 3;

const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

/** One expense account. Its amounts have one per month, as all amounts below. */
export interface Category {
  accountId: number;
  name: string;
  cents: number[];
}

export interface KeptYear {
  /** "2026-01" up to the last month shown. */
  months: string[];
  sold: number[];
  cardCost: number[];
  selling: number[];
  running: Category[];
  otherIncome: number[];
  /** The profit and loss has something in the month. */
  hasFigures: boolean[];
}

export interface Lines {
  sold: number;
  cardCost: number;
  selling: number;
  left: number;
  running: number;
  otherIncome: number;
  kept: number;
}

/** Sorts the report's accounts into the lines. Its columns run from the last month back to the business year's first. */
export function readKeptYear(statement: Statement): KeptYear {
  const columns = [...statement.columns].reverse();
  const none = () => columns.map(() => 0);
  const year: KeptYear = {
    months: columns.map((column) => column.date_from.slice(0, 7)),
    sold: none(),
    cardCost: none(),
    selling: none(),
    running: [],
    otherIncome: none(),
    hasFigures: columns.map(() => false),
  };
  let section = "";
  for (const row of statement.rows) {
    if (row.kind === "heading") section = row.label;
    if (row.kind !== "account" || row.account_id === null) continue;
    const cents = row.amounts.map((amount) => amount ?? 0).reverse();
    cents.forEach((amount, index) => {
      if (amount) year.hasFigures[index] = true;
    });
    const line = lineOf(section, row.code);
    if (line === "running") year.running.push({ accountId: row.account_id, name: row.label, cents });
    else year[line] = year[line].map((sum, index) => sum + cents[index]);
  }
  return year;
}

function lineOf(section: string, code: string | null): "sold" | "cardCost" | "selling" | "running" | "otherIncome" {
  if (section === "Income") return "sold";
  if (section === "Other Income") return "otherIncome";
  if (code && SELLING_ACCOUNTS.has(code)) return "selling";
  return section === "Cost of Goods Sold" ? "cardCost" : "running";
}

const sum = (amounts: number[]) => amounts.reduce((total, amount) => total + amount, 0);

/** The lines of one month, or of all months together without an index. */
export function linesOf(year: KeptYear, index?: number): Lines {
  const of = (amounts: number[]) => (index === undefined ? sum(amounts) : amounts[index]);
  const sold = of(year.sold);
  const cardCost = of(year.cardCost);
  const selling = of(year.selling);
  const left = sold - cardCost - selling;
  const running = sum(year.running.map((category) => of(category.cents)));
  const otherIncome = of(year.otherIncome);
  return { sold, cardCost, selling, left, running, otherIncome, kept: left - running + otherIncome };
}

export interface UsualMonth {
  /** How many months the average is over. */
  months: number;
  rough: boolean;
  running: number;
  kept: number;
  /** Of one category. */
  of: (category: Category) => number;
}

/** The month as if the running costs came evenly: those of the year so far, divided by its months. The year starts at
 * its first month with anything booked. Null when nothing is booked yet. */
export function usualMonth(year: KeptYear, beside: MonthBeside[], index: number): UsualMonth | null {
  const first = beside.findIndex((month) => month.booked > 0);
  if (first < 0 || first > index) return null;
  const months = index - first + 1;
  const average = (cents: number[]) => Math.round(sum(cents.slice(first, index + 1)) / months);
  const running = average(year.months.map((_, month) => sum(year.running.map((category) => category.cents[month]))));
  const { left, otherIncome } = linesOf(year, index);
  return {
    months,
    rough: months < ROUGH_BELOW_MONTHS,
    running,
    kept: left - running + otherIncome,
    of: (category) => average(category.cents),
  };
}

/** Biggest first, by `cents`; the ones with nothing in either column are left out. */
export function biggestFirst(rows: { category: Category; cents: number; usual: number }[]) {
  return rows
    .filter((row) => row.cents || row.usual)
    .sort((a, b) => b.cents - a.cents || b.usual - a.usual || a.category.name.localeCompare(b.category.name));
}

/** "In October you spent $1,650 to sell $2,000, and kept $350." */
export function inOneSentence(lines: Lines, when: string): string {
  const spent = money(lines.cardCost + lines.selling + lines.running);
  const other = lines.otherIncome ? `, had ${money(lines.otherIncome)} of other income` : "";
  if (!lines.sold && !other) return `${when} you sold nothing, and the costs were ${spent}.`;
  const start = lines.sold ? `spent ${spent} to sell ${money(lines.sold)}` : `sold nothing, spent ${spent}`;
  const end = lines.kept < 0 ? `lost ${money(-lines.kept)}` : `kept ${money(lines.kept)}`;
  return `${when} you ${start}${other}, and ${end}.`;
}

export function monthName(month: string): string {
  return MONTH_NAMES[Number(month.slice(5, 7)) - 1];
}

/** The month `steps` later, or earlier below zero. */
export function monthAfter(month: string, steps: number): string {
  const count = Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1 + steps;
  return `${Math.floor(count / 12)}-${String((count % 12) + 1).padStart(2, "0")}`;
}

export function lastDayOf(month: string): string {
  const [year, number] = month.split("-").map(Number);
  return `${month}-${new Date(Date.UTC(year, number, 0)).getUTCDate()}`;
}
