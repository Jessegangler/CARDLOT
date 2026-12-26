/** The periods and the words of "What each owner gets" (#430). Pure functions; the server works out every amount. */

import { businessYear, monthsIntoYear, yearEnd, yearStart } from "../../lib/businessYear";
import { lastDayOf, monthAfter, monthName } from "./keptLogic";
import type { Unit } from "./PeriodStepper";
import type { ProfitLines } from "./ownersMoneyApi";
import { money } from "./salesLogic";

export interface Period {
  from: string;
  to: string;
  label: string;
}

export const MONTHS_IN: Record<Unit, number> = { month: 1, quarter: 3, year: 12 };

/** The month, the quarter or the business year that `month` ("2026-10") is in. Quarters start with the business year. */
export function periodWith(unit: Unit, month: string): Period {
  if (unit === "year") {
    const year = businessYear(month);
    return { from: yearStart(year), to: yearEnd(year), label: String(year) };
  }
  if (unit === "month") {
    return { from: `${month}-01`, to: lastDayOf(month), label: `${monthName(month)} ${month.slice(0, 4)}` };
  }
  const first = monthAfter(month, -(monthsIntoYear(month) % 3));
  const last = monthAfter(first, 2);
  const label = `${monthName(first).slice(0, 3)} to ${monthName(last).slice(0, 3)} ${last.slice(0, 4)}`;
  return { from: `${first}-01`, to: lastDayOf(last), label };
}

/** From top to bottom, with costs below zero. A line without anything is left out, but never the sales. */
export function linesToRead(lines: ProfitLines): { label: string; cents: number }[] {
  const costs = [
    { label: "What the sold cards cost", cents: -lines.card_cost_cents },
    { label: "Selling fees (eBay, Whatnot, card payments)", cents: -lines.fees_cents },
    { label: "Shipping", cents: -lines.shipping_cents },
    { label: "Other costs", cents: -lines.other_costs_cents },
    { label: "Other income", cents: lines.other_income_cents },
  ];
  return [{ label: "Sales", cents: lines.sales_cents }, ...costs.filter((line) => line.cents)];
}

/** "In October 2026 the business kept $350.00." */
export function whatWasKept(lines: ProfitLines, label: string, soFar: boolean): string {
  const when = soFar ? `So far in ${label}` : `In ${label}`;
  if (linesToRead(lines).every((line) => !line.cents)) return `${when} nothing was sold and nothing was spent.`;
  if (lines.kept_cents < 0) return `${when} the business lost ${money(-lines.kept_cents, true)}.`;
  return `${when} the business kept ${money(lines.kept_cents, true)}.`;
}

/** 2450 is "24.5". */
export const rateText = (rate: number | null): string => (rate === null ? "" : String(rate / 100));

/** What was typed as a rate, in hundredths of a percent; undefined when it isn't one. Nothing typed is null. */
export function rateOf(typed: string): number | null | undefined {
  const text = typed.replace("%", "").trim();
  if (!text) return null;
  const rate = Math.round(Number(text) * 100);
  return rate > 0 && rate < 10_000 ? rate : undefined;
}

/** "1.5" or "1:30" as minutes; null when it isn't a time of at most a day. */
export function minutesOf(typed: string): number | null {
  const clock = /^(\d{1,2}):([0-5]\d)$/.exec(typed.trim());
  const minutes = clock ? Number(clock[1]) * 60 + Number(clock[2]) : Math.round(Number(typed.trim() || "x") * 60);
  return minutes > 0 && minutes <= 24 * 60 ? minutes : null;
}

export const hoursText = (minutes: number): string => String(Math.round((minutes / 60) * 100) / 100);
