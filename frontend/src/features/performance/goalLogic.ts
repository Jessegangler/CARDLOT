/** Progress against the goals for a month, a quarter or a year. Pure functions. */

import { daysIn } from "./dateRange";
import type { GoalMetric, Goals, GoalTarget, Sale } from "./performanceApi";
import { latestPeriods, periodOf, type Period } from "./periods";
import type { PeriodLength } from "./purchases/purchasesLogic";
import { isRate, metricOf, salesBetween, show, type BarMetric } from "./salesLogic";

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
  { key: "gross", label: "Gross profit", optional: true },
  { key: "margin", label: "Profit margin", optional: true },
  { key: "average", label: "Profit per sale", optional: true },
  { key: "fee_rate", label: "Fee rate", optional: true, atMost: true },
];

/** The box on Performance with the same figure, so a goal is never worked out in a way of its own. */
const boxOf = (metric: GoalMetric): BarMetric => (metric === "fee_rate" ? "feeRate" : metric);

export const showGoal = (metric: GoalMetric, value: number | null): string => show(boxOf(metric), value);

/** A rate or an average can move either way until the period ends, and has no pace. */
const isAverage = (metric: GoalMetric) => isRate(boxOf(metric));

export type GoalUnit = "money" | "percent" | "count";

export function unitOf(metric: GoalMetric): GoalUnit {
  if (metric === "margin" || metric === "fee_rate") return "percent";
  return metric === "cards" || metric === "days" ? "count" : "money";
}

const isAtMost = (metric: GoalMetric) => GOALS.some((goal) => goal.key === metric && goal.atMost);

/** The measures a business follows: the usual ones, and any other it has or had a goal for. */
export function trackedGoals(current: Goals, past: GoalTarget[]): GoalMeasure[] {
  return GOALS.filter(
    ({ key, optional }) =>
      !optional || current[key] !== null || past.some((row) => row.metric === key && row.target !== null),
  );
}

/** What these sales come to. An average is rounded to what is shown, so that is also what is judged. It is null when no
 * sale has what it is worked out from, such as a purchase date for days to sell. */
export function measured(sales: Sale[], metric: GoalMetric): number | null {
  const value = metricOf(sales, boxOf(metric), 0);
  return value === null ? null : Math.round(value);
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
  if (isAverage(metric) || value === null) {
    return { value, target, percent, heading: null, daysLeft, text: averageText(metric, value, target) };
  }
  const heading = Math.round((value * (daysGone + daysLeft)) / daysGone);
  const togo = `${showGoal(metric, target - value)} to go`;
  const text =
    value >= target
      ? "Goal reached."
      : daysLeft === 0
        ? `${togo}, last day.`
        : `${togo} with ${daysLeft} ${daysLeft === 1 ? "day" : "days"} left. ` +
          `At this pace the ${length} ends at ${showGoal(metric, heading)}.`;
  return { value, target, percent, heading, daysLeft, text };
}

function averageText(metric: GoalMetric, value: number | null, target: number): string {
  if (value === null) {
    if (metric === "days") return "Nothing sold with a purchase date yet.";
    return metric === "fee_rate" ? "Nothing sold with known fees yet." : "Nothing sold yet.";
  }
  if (meets(metric, value, target)) return "On target so far.";
  const apart = Math.abs(value - target);
  const points = `${apart} ${apart === 1 ? "point" : "points"}`;
  const words = unitOf(metric) === "percent" ? points : showGoal(metric, apart);
  return `${words} ${isAtMost(metric) ? "over" : "under"} the goal so far.`;
}

export interface HistoryRow {
  label: string;
  values: Record<GoalMetric, { value: number | null; hadGoal: boolean; reached: boolean | null }>;
}

const forEachGoal = <T>(valueOf: (metric: GoalMetric) => T) =>
  Object.fromEntries(GOALS.map(({ key }) => [key, valueOf(key)])) as Record<GoalMetric, T>;

/** The goals a period had. null for one that had none, or from before targets were kept: nothing is guessed. */
export function goalsAt(targets: GoalTarget[], period: Period): Goals {
  const goals = forEachGoal((): number | null => null);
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
    if (target === null || (running && (isAverage(metric) || !meets(metric, value, target)))) {
      return { value, hadGoal, reached: null };
    }
    return { value, hadGoal, reached: meets(metric, value, target) };
  };
  return latestPeriods(length, today, PERIODS_SHOWN[length]).map((period) => ({
    label: period.label,
    values: forEachGoal((metric) => cell(metric, period)),
  }));
}

/** What was typed, as cents, percent, cards or days. null takes the goal away; undefined is not a goal. */
export function readTarget(metric: GoalMetric, typed: string): number | null | undefined {
  const text = typed.replace(/[$%,\s]/g, "");
  if (!text) return null;
  const unit = unitOf(metric);
  const whole = unit !== "money";
  const pattern = whole ? /^\d+$/ : /^\d+(\.\d{1,2})?$/;
  const target = pattern.test(text) ? Math.round(Number(text) * (whole ? 1 : 100)) : 0;
  const isPossible = target > 0 && (unit !== "percent" || target <= 100);
  return isPossible ? target : undefined;
}
