/** The quick dates and ready-made layouts of the report screens, as Xero offers them. A year is the business's own. */

import { monthsIntoYear } from "../../../../lib/businessYear";
import type { CompareBy } from "../../api";

export interface DateRange {
  from: string;
  to: string;
}

export interface QuickRange {
  label: string;
  range: (today: Date) => DateRange;
}

export const QUICK_RANGES: QuickRange[] = [
  { label: "This month", range: (today) => months(today, 0, 1) },
  { label: "This quarter", range: (today) => months(today, -(today.getMonth() % 3), 3) },
  { label: "This year", range: (today) => months(today, -intoYear(today), 12) },
  { label: "Last month", range: (today) => months(today, -1, 1) },
  { label: "Last quarter", range: (today) => months(today, -(today.getMonth() % 3) - 3, 3) },
  { label: "Last year", range: (today) => months(today, -intoYear(today) - 12, 12) },
  { label: "Month to date", range: (today) => ({ ...months(today, 0, 1), to: iso(today) }) },
  { label: "Quarter to date", range: (today) => ({ ...months(today, -(today.getMonth() % 3), 3), to: iso(today) }) },
  { label: "Year to date", range: (today) => ({ ...months(today, -intoYear(today), 12), to: iso(today) }) },
];

export const YEAR_TO_DATE = "Year to date";

export interface Comparison {
  periods: number;
  by: CompareBy;
}

export const NO_COMPARISON: Comparison = { periods: 0, by: "month" };

/** Dates and comparison together, in one click. */
export interface ReadyLayout {
  label: string;
  range: string;
  comparison: (today: Date) => Comparison;
}

export const RANGE_LAYOUTS: ReadyLayout[] = [
  {
    label: "Current and previous 3 months",
    range: "This month",
    comparison: () => ({ periods: 3, by: "month" }),
  },
  {
    label: "This year by month",
    range: "This month",
    comparison: (today) => ({ periods: intoYear(today), by: "month" }),
  },
  { label: "Month to date comparison", range: "Month to date", comparison: () => ({ periods: 1, by: "month" }) },
  { label: "Year to date comparison", range: YEAR_TO_DATE, comparison: () => ({ periods: 1, by: "year" }) },
];

/** For the statements that are as of one day: the end of the quick range is the day. */
export const DAY_LAYOUTS: ReadyLayout[] = [
  { label: "Monthly comparison", range: "Last month", comparison: () => ({ periods: 2, by: "month" }) },
  { label: "Quarterly comparison", range: "Last quarter", comparison: () => ({ periods: 2, by: "quarter" }) },
  { label: "Yearly comparison", range: "Last year", comparison: () => ({ periods: 1, by: "year" }) },
];

export function quickRange(label: string, today: Date): DateRange {
  const found = QUICK_RANGES.find((item) => item.label === label);
  if (!found) throw new Error(`No quick range is called ${label}.`);
  return found.range(today);
}

/** The quick range these dates are, so the picker can show its name; "" when they were typed by hand. */
export function quickRangeName(range: DateRange, today: Date): string {
  const found = QUICK_RANGES.find((item) => {
    const candidate = item.range(today);
    return candidate.from === range.from && candidate.to === range.to;
  });
  return found?.label ?? "";
}

const intoYear = (today: Date) => monthsIntoYear(iso(today));

/** Whole months, starting `offset` months from this one. */
function months(today: Date, offset: number, count: number): DateRange {
  const start = new Date(today.getFullYear(), today.getMonth() + offset, 1);
  const end = new Date(today.getFullYear(), today.getMonth() + offset + count, 0);
  return { from: iso(start), to: iso(end) };
}

function iso(day: Date): string {
  const pad = (part: number) => String(part).padStart(2, "0");
  return `${day.getFullYear()}-${pad(day.getMonth() + 1)}-${pad(day.getDate())}`;
}
