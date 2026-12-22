/** Date ranges for the Performance tab: presets, quarters, exact dates, and how a range is cut into bars. Dates are
 * ISO strings (2026-12-21) in the user's own calendar. Pure functions. */

export interface DateRange {
  from: string;
  to: string;
  /** "Last 90 days", "Q3 2026"; exact dates use the dates themselves. */
  label: string;
}

/** Before any CARDLOT sale, for "All time". */
export const BEGINNING = "2000-01-01";

const DAY_MS = 24 * 60 * 60 * 1000;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** Ranges up to this many days get a bar per day, then per week, and longer ones per month. */
const MOST_DAY_BARS = 14;
const MOST_DAYS_IN_WEEK_BARS = 92;

function toTime(day: string): number {
  return Date.parse(`${day}T00:00:00Z`);
}

function toDay(time: number): string {
  return new Date(time).toISOString().slice(0, 10);
}

/** Month may run past 0-11: monthStart(2026, -1) is December 2025. */
function monthStart(year: number, month: number): string {
  return toDay(Date.UTC(year, month, 1));
}

export function addDays(day: string, days: number): string {
  return toDay(toTime(day) + days * DAY_MS);
}

export function daysIn(range: Pick<DateRange, "from" | "to">): number {
  return Math.round((toTime(range.to) - toTime(range.from)) / DAY_MS) + 1;
}

export function todayLocal(now: Date = new Date()): string {
  return toDay(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
}

/** "Dec 21", or "Dec 21, 2026" with the year. */
export function dayLabel(day: string, withYear = false): string {
  const [year, month, date] = day.split("-").map(Number);
  return `${MONTHS[month - 1]} ${date}${withYear ? `, ${year}` : ""}`;
}

/** "Sep 23 – Dec 21, 2026", with both years when they differ. */
export function datesLabel(range: Pick<DateRange, "from" | "to">): string {
  if (range.from === range.to) return dayLabel(range.to, true);
  const sameYear = range.from.slice(0, 4) === range.to.slice(0, 4);
  return `${dayLabel(range.from, !sameYear)} – ${dayLabel(range.to, true)}`;
}

export function presets(today: string): DateRange[] {
  const year = Number(today.slice(0, 4));
  const month = Number(today.slice(5, 7)) - 1;
  const quarterMonth = month - (month % 3);
  const lastDays = (days: number) => ({ from: addDays(today, 1 - days), to: today, label: `Last ${days} days` });
  return [
    lastDays(7),
    lastDays(30),
    lastDays(90),
    { from: monthStart(year, month), to: today, label: "This month" },
    { from: monthStart(year, month - 1), to: addDays(monthStart(year, month), -1), label: "Last month" },
    { from: monthStart(year, quarterMonth), to: today, label: "This quarter" },
    { from: `${year}-01-01`, to: today, label: "Year to date" },
    { from: monthStart(year, month - 11), to: today, label: "Last 12 months" },
    { from: BEGINNING, to: today, label: "All time" },
  ];
}

/** What Performance and Home show until other dates are chosen. */
export function firstRange(today: string): DateRange {
  return presets(today).find((preset) => preset.label === "Last 90 days") as DateRange;
}

/** The four quarters of a year. One that has not started yet has nothing to show. */
export function quarters(year: number, today: string): (DateRange & { started: boolean })[] {
  return [0, 1, 2, 3].map((quarter) => {
    const from = monthStart(year, quarter * 3);
    const to = addDays(monthStart(year, quarter * 3 + 3), -1);
    return { from, to, label: `Q${quarter + 1} ${year}`, started: from <= today };
  });
}

/** The same number of days just before, to compare with. "All time" has nothing before it. */
export function rangeBefore(range: DateRange): DateRange | null {
  if (range.from === BEGINNING) return null;
  const days = daysIn(range);
  return { from: addDays(range.from, -days), to: addDays(range.from, -1), label: `the ${days} days before` };
}

export interface Bucket {
  from: string;
  to: string;
  label: string;
}

/** Cuts a range into the bars of the chart. */
export function buckets(range: Pick<DateRange, "from" | "to">): { unit: "day" | "week" | "month"; bars: Bucket[] } {
  const days = daysIn(range);
  if (days > MOST_DAYS_IN_WEEK_BARS) return { unit: "month", bars: monthBars(range) };
  const step = days <= MOST_DAY_BARS ? 1 : 7;
  const bars: Bucket[] = [];
  for (let from = range.from; from <= range.to; from = addDays(from, step)) {
    const end = addDays(from, step - 1);
    bars.push({ from, to: end < range.to ? end : range.to, label: dayLabel(from) });
  }
  return { unit: step === 1 ? "day" : "week", bars };
}

function monthBars(range: Pick<DateRange, "from" | "to">): Bucket[] {
  const manyYears = range.from.slice(0, 4) !== range.to.slice(0, 4);
  const bars: Bucket[] = [];
  let from = range.from;
  while (from <= range.to) {
    const [year, month] = from.split("-").map(Number);
    const next = monthStart(year, month);
    const end = addDays(next, -1);
    const label = MONTHS[month - 1] + (manyYears ? ` ’${String(year).slice(2)}` : "");
    bars.push({ from, to: end < range.to ? end : range.to, label });
    from = next;
  }
  return bars;
}
