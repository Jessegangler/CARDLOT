/** Progress against the goals for a month, a quarter or a year. Pure functions. */

import { daysIn } from "./dateRange";
import type { GoalMetric, Goals, GoalTarget, Sale } from "./performanceApi";
import { latestPeriods, periodOf, type Period } from "./periods";
import type { PeriodLength } from "./purchases/purchasesLogic";
import { metricOf, salesBetween, show, total } from "./salesLogic";

export interface GoalMeasure {
  key: GoalMetric;
  label: string;
  /** Shown only to a business that set a goal for it. */
  optional?: boolean;
  /** The target is the most it may be, not what to reach. */
  atMost?: boolean;
}

export const GOALS: GoalMeasure[] = [
  { key: "sales", label: "Sales" },
  { key: "profit", label: "Net profit" },
  { key: "cards", label: "Cards sold" },
  { key: "days", label: "Days to sell", optional: true, atMost: true },
];

const isAtMost = (metric: GoalMetric) => GOALS.some((goal) => goal.key === metric && goal.atMost);

/** The measures a business follows: the usual ones, and any other it has or had a goal for. */
export function trackedGoals(current: Goals, past: GoalTarget[]): GoalMeasure[] {
  return GOALS.filter(
    ({ key, optional }) =>
      !optional || current[key] !== null || past.some((row) => row.metric === key && row.target !== null),
  );
}

/** What these sales come to. Days to sell is a whole number, so what is judged is what is shown, and null when no card
 * sold has a purchase date. */
export function measured(sales: Sale[], metric: GoalMetric): number | null {
  if (metric !== "days") return total(sales, metric);
  const days = metricOf(sales, "days", 0);
  return days === null ? null : Math.round(days);
}

/** Whether a value meets a target. No value meets none. */
export function meets(metric: GoalMetric, value: number | null, target: number): boolean {
  if (value === null) return false;
  return isAtMost(metric) ? value <= target : value >= target;
}

/** How far towards the target, in percent; past 100 when more than reached. Rounded down, so a goal just missed never reads 100%. */
export function percentOfGoal(metric: GoalMetric, value: number | null, target: number): number {
  if (value === null) return 0;
  if (isAtMost(metric) && meets(metric, value, target)) return 100;
  const share = isAtMost(metric) ? target / value : value / target;
  return Math.max(0, Math.floor(100 * share));
}

/** How many periods the history lists, the current one included. */
const PERIODS_SHOWN: Record<PeriodLength, number> = { month: 6, quarter: 4, year: 2 };

export const HISTORY_TITLES: Record<PeriodLength, string> = {
  month: "The last six months against the goal each one had",
  quarter: "The last four quarters against the goal each one had",
  year: "This year and last year against the goal each one had",
};

export interface Progress {
  value: number | null;
  target: number;
  percent: number;
  /** Where the period ends at the pace so far. null for an average, which has no pace. */
  heading: number | null;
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
  const value = measured(salesBetween(sales, { from, to: today }), metric);
  const daysGone = daysIn({ from, to: today });
  const daysLeft = daysIn({ from: today, to }) - 1;
  const percent = Math.min(100, percentOfGoal(metric, value, target));
  if (metric === "days" || value === null) {
    return { value, target, percent, heading: null, daysLeft, text: averageText(metric, value, target) };
  }
  const heading = Math.round((value * (daysGone + daysLeft)) / daysGone);
  const togo = `${show(metric, target - value)} to go`;
  const text =
    value >= target
      ? "Goal reached."
      : daysLeft === 0
        ? `${togo}, last day.`
        : `${togo} with ${daysLeft} ${daysLeft === 1 ? "day" : "days"} left. ` +
          `At this pace the ${length} ends at ${show(metric, heading)}.`;
  return { value, target, percent, heading, daysLeft, text };
}

function averageText(metric: GoalMetric, value: number | null, target: number): string {
  if (value === null) return "Nothing sold with a purchase date yet.";
  return meets(metric, value, target) ? "On target so far." : `${show(metric, value - target)} over the goal so far.`;
}

export interface HistoryRow {
  label: string;
  values: Record<GoalMetric, { value: number | null; hadGoal: boolean; reached: boolean | null }>;
}

/** The goals a period had. null for one that had none, or from before targets were kept: nothing is guessed. */
export function goalsAt(targets: GoalTarget[], period: Period): Goals {
  const goals: Goals = { sales: null, profit: null, cards: null, days: null };
  // Oldest first, so the last one that had started by then wins.
  for (const row of targets) if (row.starts <= period.from) goals[row.metric] = row.target;
  return goals;
}

/** The last periods, newest first, each against its own goals. `reached` is null without a goal, and for the current
 * period until it is reached; an average can still move either way until the period ends. */
export function goalHistory(sales: Sale[], targets: GoalTarget[], today: string, length: PeriodLength): HistoryRow[] {
  const cell = (metric: GoalMetric, period: Period) => {
    const value = measured(salesBetween(sales, period), metric);
    const target = goalsAt(targets, period)[metric];
    const hadGoal = target !== null;
    const running = period.to >= today;
    if (target === null || (running && (isAtMost(metric) || !meets(metric, value, target)))) {
      return { value, hadGoal, reached: null };
    }
    return { value, hadGoal, reached: meets(metric, value, target) };
  };
  return latestPeriods(length, today, PERIODS_SHOWN[length]).map((period) => ({
    label: period.label,
    values: {
      sales: cell("sales", period),
      profit: cell("profit", period),
      cards: cell("cards", period),
      days: cell("days", period),
    },
  }));
}

/** What was typed, as cents, cards or days. null takes the goal away; undefined is not a goal. */
export function readTarget(metric: GoalMetric, typed: string): number | null | undefined {
  const text = typed.replace(/[$,\s]/g, "");
  if (!text) return null;
  const whole = metric === "cards" || metric === "days";
  const pattern = whole ? /^\d+$/ : /^\d+(\.\d{1,2})?$/;
  const target = pattern.test(text) ? Math.round(Number(text) * (whole ? 1 : 100)) : 0;
  return target > 0 ? target : undefined;
}
