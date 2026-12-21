/** Progress against the monthly goals. Pure functions. */

import { addDays, buckets, daysIn, type Bucket } from "./dateRange";
import type { GoalMetric, Goals, Sale } from "./performanceApi";
import { salesBetween, show, total } from "./salesLogic";

export const GOALS: { key: GoalMetric; label: string }[] = [
  { key: "sales", label: "Sales" },
  { key: "profit", label: "Net profit" },
  { key: "cards", label: "Cards sold" },
];

/** How many months the page looks at, this one included. */
export const MONTHS_SHOWN = 6;

/** The first day of the oldest month shown. */
export function historyStart(today: string): string {
  const [year, month] = today.split("-").map(Number);
  return new Date(Date.UTC(year, month - MONTHS_SHOWN, 1)).toISOString().slice(0, 10);
}

export interface Progress {
  value: number;
  target: number;
  percent: number;
  /** Where the month ends at the pace so far. */
  heading: number;
  daysLeft: number;
  text: string;
}

export function progress(metric: GoalMetric, target: number, sales: Sale[], today: string): Progress {
  const [year, month] = today.split("-").map(Number);
  const monthStart = `${today.slice(0, 7)}-01`;
  const monthEnd = addDays(new Date(Date.UTC(year, month, 1)).toISOString().slice(0, 10), -1);
  const value = total(salesBetween(sales, { from: monthStart, to: today }), metric);
  const daysGone = daysIn({ from: monthStart, to: today });
  const daysLeft = daysIn({ from: today, to: monthEnd }) - 1;
  const heading = Math.round((value * (daysGone + daysLeft)) / daysGone);
  const togo = `${show(metric, target - value)} to go`;
  const text =
    value >= target
      ? "Goal reached."
      : daysLeft === 0
        ? `${togo}, last day.`
        : `${togo} with ${daysLeft} ${daysLeft === 1 ? "day" : "days"} left. ` +
          `At this pace the month ends at ${show(metric, heading)}.`;
  return {
    value,
    target,
    percent: Math.min(100, Math.max(0, Math.round((100 * value) / target))),
    heading,
    daysLeft,
    text,
  };
}

export interface MonthRow {
  label: string;
  values: Record<GoalMetric, { value: number; reached: boolean | null }>;
}

/** The last months against today's goals, newest first. `reached` is null without a goal, and for this month until it
 * is reached. */
export function monthHistory(sales: Sale[], goals: Goals, today: string): MonthRow[] {
  const { bars } = buckets({ from: historyStart(today), to: today });
  const cell = (metric: GoalMetric, bar: Bucket) => {
    const value = total(salesBetween(sales, bar), metric);
    const target = goals[metric];
    if (target === null || (bar.to === today && value < target)) return { value, reached: null };
    return { value, reached: value >= target };
  };
  return bars
    .map((bar) => ({
      label: bar.label,
      values: { sales: cell("sales", bar), profit: cell("profit", bar), cards: cell("cards", bar) },
    }))
    .reverse();
}

/** What was typed, as cents or cards. null takes the goal away; undefined is not a goal. */
export function readTarget(metric: GoalMetric, typed: string): number | null | undefined {
  const text = typed.replace(/[$,\s]/g, "");
  if (!text) return null;
  const pattern = metric === "cards" ? /^\d+$/ : /^\d+(\.\d{1,2})?$/;
  const target = pattern.test(text) ? Math.round(Number(text) * (metric === "cards" ? 1 : 100)) : 0;
  return target > 0 ? target : undefined;
}
