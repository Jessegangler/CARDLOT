/** Progress against the goals for a month, a quarter or a year. Pure functions. */

import { daysIn } from "./dateRange";
import type { GoalMetric, Goals, GoalTarget, Sale } from "./performanceApi";
import { latestPeriods, periodOf, type Period } from "./periods";
import type { PeriodLength } from "./purchases/purchasesLogic";
import { salesBetween, show, total } from "./salesLogic";

export const GOALS: { key: GoalMetric; label: string }[] = [
  { key: "sales", label: "Sales" },
  { key: "profit", label: "Net profit" },
  { key: "cards", label: "Cards sold" },
];

/** How many periods the history lists, the current one included. */
const PERIODS_SHOWN: Record<PeriodLength, number> = { month: 6, quarter: 4, year: 2 };

export const HISTORY_TITLES: Record<PeriodLength, string> = {
  month: "The last six months against the goal each one had",
  quarter: "The last four quarters against the goal each one had",
  year: "This year and last year against the goal each one had",
};

export interface Progress {
  value: number;
  target: number;
  percent: number;
  /** Where the period ends at the pace so far. */
  heading: number;
  daysLeft: number;
  text: string;
}

export function progress(
  metric: GoalMetric,
  target: number,
  sales: Sale[],
  today: string,
  length: PeriodLength,
): Progress {
  const { from, to } = periodOf(length, today);
  const value = total(salesBetween(sales, { from, to: today }), metric);
  const daysGone = daysIn({ from, to: today });
  const daysLeft = daysIn({ from: today, to }) - 1;
  const heading = Math.round((value * (daysGone + daysLeft)) / daysGone);
  const togo = `${show(metric, target - value)} to go`;
  const text =
    value >= target
      ? "Goal reached."
      : daysLeft === 0
        ? `${togo}, last day.`
        : `${togo} with ${daysLeft} ${daysLeft === 1 ? "day" : "days"} left. ` +
          `At this pace the ${length} ends at ${show(metric, heading)}.`;
  return {
    value,
    target,
    percent: Math.min(100, Math.max(0, Math.round((100 * value) / target))),
    heading,
    daysLeft,
    text,
  };
}

export interface HistoryRow {
  label: string;
  values: Record<GoalMetric, { value: number; hadGoal: boolean; reached: boolean | null }>;
}

/** The goals a period had. null for one that had none, or from before targets were kept: nothing is guessed. */
export function goalsAt(targets: GoalTarget[], period: Period): Goals {
  const goals: Goals = { sales: null, profit: null, cards: null };
  // Oldest first, so the last one that had started by then wins.
  for (const row of targets) if (row.starts <= period.from) goals[row.metric] = row.target;
  return goals;
}

/** The last periods, newest first, each against its own goals. `reached` is null without a goal, and for the current
 * period until it is reached. */
export function goalHistory(sales: Sale[], targets: GoalTarget[], today: string, length: PeriodLength): HistoryRow[] {
  const cell = (metric: GoalMetric, period: Period) => {
    const value = total(salesBetween(sales, period), metric);
    const target = goalsAt(targets, period)[metric];
    const hadGoal = target !== null;
    if (target === null || (period.to >= today && value < target)) return { value, hadGoal, reached: null };
    return { value, hadGoal, reached: value >= target };
  };
  return latestPeriods(length, today, PERIODS_SHOWN[length]).map((period) => ({
    label: period.label,
    values: { sales: cell("sales", period), profit: cell("profit", period), cards: cell("cards", period) },
  }));
}

/** What was typed, as cents or cards. null takes the goal away; undefined is not a goal. */
export function readTarget(metric: GoalMetric, typed: string): number | null | undefined {
  const text = typed.replace(/[$,\s]/g, "");
  if (!text) return null;
  const pattern = metric === "cards" ? /^\d+$/ : /^\d+(\.\d{1,2})?$/;
  const target = pattern.test(text) ? Math.round(Number(text) * (metric === "cards" ? 1 : 100)) : 0;
  return target > 0 ? target : undefined;
}
