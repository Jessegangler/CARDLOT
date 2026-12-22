/** The calendar months, quarters and years that goals and recaps are counted in. Pure functions. */

import { addDays } from "./dateRange";
import { periodLabel, type PeriodLength } from "./purchases/purchasesLogic";

export interface Period {
  length: PeriodLength;
  /** "2026-12", "2026-Q4" or "2026", as the server writes periods. */
  key: string;
  from: string;
  to: string;
  /** "Dec 2026", "Q4 2026", "2026". */
  label: string;
}

export const PERIOD_LENGTHS: { length: PeriodLength; label: string }[] = [
  { length: "month", label: "Month" },
  { length: "quarter", label: "Quarter" },
  { length: "year", label: "Year" },
];

const MONTHS_IN: Record<PeriodLength, number> = { month: 1, quarter: 3, year: 12 };

/** The period a day falls in. */
export function periodOf(length: PeriodLength, day: string): Period {
  const [year, month] = day.split("-").map(Number);
  const months = MONTHS_IN[length];
  const firstMonth = month - 1 - ((month - 1) % months);
  const firstDay = (monthIndex: number) => new Date(Date.UTC(year, monthIndex, 1)).toISOString().slice(0, 10);
  const from = firstDay(firstMonth);
  const keys: Record<PeriodLength, string> = {
    month: from.slice(0, 7),
    quarter: `${year}-Q${firstMonth / 3 + 1}`,
    year: String(year),
  };
  const key = keys[length];
  return { length, key, from, to: addDays(firstDay(firstMonth + months), -1), label: periodLabel(key) };
}

export function periodBefore(period: Period): Period {
  return periodOf(period.length, addDays(period.from, -1));
}

/** The period today is in and the ones before it, newest first. */
export function latestPeriods(length: PeriodLength, today: string, count: number): Period[] {
  const periods = [periodOf(length, today)];
  while (periods.length < count) periods.push(periodBefore(periods[periods.length - 1]));
  return periods;
}

/** Every period that is over, newest first, back to the one with the first sale. */
export function finishedPeriods(length: PeriodLength, today: string, firstSale: string): Period[] {
  const periods: Period[] = [];
  let period = periodBefore(periodOf(length, today));
  while (period.to >= firstSale) {
    periods.push(period);
    period = periodBefore(period);
  }
  return periods;
}
